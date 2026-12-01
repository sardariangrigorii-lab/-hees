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

  async init(base: string) {
    if (this.landmarker) return;
    const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
    const make = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: `${base}models/face_landmarker.task`, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
    try {
      this.landmarker = await make('GPU');
    } catch {
      this.landmarker = await make('CPU');
    }
  }

  /** номер запуска: поток, пришедший после stop() или нового запуска, сразу закрывается */
  private gen = 0;
  private starting: Promise<void> | null = null;

  /** Запуск камеры. Одновременно идёт не больше одного запуска. */
  startCamera(): Promise<void> {
    if (this.running) return Promise.resolve();
    if (this.starting) return this.starting;
    const gen = ++this.gen;
    const job = (async () => {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      if (gen !== this.gen) {
        // пока ждали разрешения, вкладку скрыли или камеру остановили — этот поток не нужен
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      if (gen !== this.gen) return;
      this.running = true;
      this.loop();
    })();
    this.starting = job;
    const clear = () => {
      if (this.starting === job) this.starting = null;
    };
    job.then(clear, clear);
    return job;
  }

  stop() {
    this.gen++;
    this.starting = null;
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
    if (!this.running || !this.landmarker) return;
    const v = this.video;
    // браузер мог поставить видео на паузу — запускаем снова
    if (v.paused && this.stream) v.play().catch(() => {});
    if (v.readyState >= 2 && v.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = v.currentTime;
      const t = performance.now();
      let frame: TrackerFrame;
      try {
        const r = this.landmarker.detectForVideo(v, t);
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
      for (const l of this.listeners) l(frame);
    }
    this.loop();
  };
}
