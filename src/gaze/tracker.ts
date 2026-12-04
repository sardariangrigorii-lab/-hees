// Камера и MediaPipe Face Landmarker. Выдаёт на каждый кадр вектор признаков или причину, почему его нет.

import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { extractFeatures, type FrameStatus } from './features';

export interface TrackerFrame {
  t: number;
  status: FrameStatus;
  features: number[] | null;
}

export class Tracker {
  video: HTMLVideoElement;
  private landmarker: FaceLandmarker | null = null;
  private stream: MediaStream | null = null;
  private running = false;
  private listeners: ((f: TrackerFrame) => void)[] = [];
  private lastVideoTime = -1;
  private initP: Promise<void> | null = null;
  private startP: Promise<void> | null = null;
  private fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private base = '';
  /** какой способ счёта сейчас и сколько мс на кадр (медиана) — для данных помощнику */
  perf: { delegate: 'GPU' | 'CPU'; ms: number | null; tried: string[] } = { delegate: 'GPU', ms: null, tried: [] };
  private times: number[] = [];
  private probe: 'gpu' | 'switching' | 'cpu' | 'done' = 'gpu';
  private gpuMs = 0;
  private spare: FaceLandmarker | null = null;
  /** ход загрузки файлов распознавания: загружено и всего байт */
  onProgress: ((loaded: number, total: number) => void) | null = null;

  constructor() {
    this.video = document.createElement('video');
    this.video.playsInline = true;
    this.video.muted = true;
  }

  onFrame(cb: (f: TrackerFrame) => void) {
    this.listeners.push(cb);
  }

  get ready(): boolean {
    return this.landmarker !== null;
  }

  /**
   * Загрузка распознавания. Можно звать заранее (на главной, пока помощник усаживает игрока) и сколько угодно раз:
   * загрузка одна. Файлы сначала скачиваются с отсчётом байт (для «Загружено N из M МБ»), потом MediaPipe берёт их из кэша.
   */
  init(base: string): Promise<void> {
    this.initP ??= this.load(base).catch((e) => {
      this.initP = null; // следующая попытка — заново
      throw e;
    });
    return this.initP;
  }

  private async load(base: string) {
    if (this.landmarker) return;
    this.base = base;
    const wasm = `${base}mediapipe/wasm-${__MP_VER__}`;
    const model = await this.prefetch([`${wasm}/vision_wasm_internal.wasm`, `${base}models/face_landmarker.task`]);
    this.fileset = await FilesetResolver.forVisionTasks(wasm);
    try {
      this.landmarker = await this.make('GPU', model);
      this.perf.delegate = 'GPU';
    } catch {
      this.landmarker = await this.make('CPU', model);
      this.perf.delegate = 'CPU';
      this.probe = 'done';
    }
    this.perf.tried.push(this.perf.delegate);
  }

  private modelBuf: Uint8Array | null = null;
  private make(delegate: 'GPU' | 'CPU', model: Uint8Array | null = this.modelBuf) {
    return FaceLandmarker.createFromOptions(this.fileset!, {
      baseOptions: model ? { modelAssetBuffer: model, delegate } : { modelAssetPath: `${this.base}models/face_landmarker.task`, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
  }

  /** Скачивает файлы параллельно с подсчётом байт; модель возвращает в памяти, wasm остаётся в кэше браузера. */
  private async prefetch(urls: string[]): Promise<Uint8Array | null> {
    const loaded = urls.map(() => 0), total = urls.map(() => 0);
    const report = () => this.onProgress?.(loaded.reduce((a, b) => a + b, 0), total.reduce((a, b) => a + b, 0));
    const one = async (url: string, i: number, keep: boolean): Promise<Uint8Array | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok || !res.body) return null;
        total[i] = Number(res.headers.get('content-length')) || 0;
        const reader = res.body.getReader();
        const parts: Uint8Array[] = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          loaded[i] += value.length;
          if (loaded[i] > total[i]) total[i] = loaded[i];
          if (keep) parts.push(value);
          report();
        }
        if (!keep) return null;
        const out = new Uint8Array(loaded[i]);
        let o = 0;
        for (const p of parts) { out.set(p, o); o += p.length; }
        return out;
      } catch {
        return null; // без отсчёта: MediaPipe скачает сам
      }
    };
    const [, model] = await Promise.all(urls.map((u, i) => one(u, i, i === urls.length - 1)));
    this.modelBuf = model;
    return model;
  }

  /** Включить камеру. Повторный вызов, пока камера включается, ждёт того же включения (без второго потока). */
  startCamera(): Promise<void> {
    this.startP ??= this.openCamera().finally(() => (this.startP = null));
    return this.startP;
  }

  private async openCamera() {
    this.stop(); // старый поток закрывается: иначе камера остаётся занятой
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  get active() {
    return this.running;
  }

  private loop = () => {
    if (!this.running) return;
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    // на паузе requestVideoFrameCallback не вызывается — тогда проверяем по таймеру и перезапускаем видео
    if (v.paused) setTimeout(this.process, 100);
    else if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(this.process);
    else requestAnimationFrame(this.process);
  };

  private process = () => {
    if (!this.running) return;
    // камера включилась раньше, чем загрузилось распознавание: ждём его
    if (!this.landmarker) return void setTimeout(this.loop, 100);
    const v = this.video;
    // браузер мог поставить видео на паузу — запускаем снова
    if (v.paused && this.stream) v.play().catch(() => {});
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      const t = performance.now();
      let frame: TrackerFrame;
      try {
        const t0 = performance.now();
        const r = this.landmarker.detectForVideo(v, t);
        this.measure(performance.now() - t0);
        const lm = r.faceLandmarks?.[0];
        if (!lm) frame = { t, status: 'noface', features: null };
        else {
          const cats = r.faceBlendshapes?.[0]?.categories ?? [];
          const blink = (n: string) => cats.find((c) => c.categoryName === n)?.score ?? 0;
          const res = extractFeatures({
            landmarks: lm,
            matrix: r.facialTransformationMatrixes?.[0]?.data,
            blinkLeft: blink('eyeBlinkLeft'),
            blinkRight: blink('eyeBlinkRight'),
            width: v.videoWidth,
            height: v.videoHeight,
          });
          frame = { t, ...res };
        }
      } catch {
        frame = { t, status: 'noface', features: null };
      }
      // ошибка в обработчике экрана не должна останавливать распознавание
      for (const l of this.listeners) {
        try { l(frame); } catch (e) { console.error(e); this.onError?.(e); }
      }
    }
    this.loop();
  };

  /** ошибка в обработчике кадра (для общего перехвата в игре) */
  onError: ((e: unknown) => void) | null = null;

  /**
   * Видеокарта бывает медленнее процессора (старый или программный WebGL). Первые 30 кадров меряем;
   * если кадр дольше 28 мс — пробуем процессор и оставляем более быстрый способ.
   */
  private measure(ms: number) {
    if (this.probe === 'done' || this.probe === 'switching') return;
    this.times.push(ms);
    if (this.times.length < 30) return;
    const med = [...this.times].sort((a, b) => a - b)[15];
    this.times = [];
    this.perf.ms = Math.round(med);
    if (this.probe === 'gpu') {
      if (med <= 28) { this.probe = 'done'; return; }
      this.gpuMs = med;
      this.probe = 'switching';
      this.make('CPU').then((cpu) => {
        this.spare = this.landmarker;
        this.landmarker = cpu;
        this.perf.delegate = 'CPU';
        this.perf.tried.push('CPU');
        this.probe = 'cpu';
      }, () => { this.probe = 'done'; });
      return;
    }
    // probe === 'cpu': процессор заметно быстрее — оставляем его, иначе возвращаем видеокарту
    if (med > this.gpuMs * 0.8 && this.spare) {
      const cpu = this.landmarker;
      this.landmarker = this.spare;
      this.perf.delegate = 'GPU';
      this.perf.ms = Math.round(this.gpuMs);
      cpu?.close();
    } else this.spare?.close();
    this.spare = null;
    this.probe = 'done';
  }
}
