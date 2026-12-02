// Отправка данных калибровки разработчику без файлов: одна кнопка открывает на GitHub
// новую заявку (issue) с уже вписанными данными, игроку остаётся нажать «Submit».
// Данные сжимаются (gzip + base64), в них нет видео и картинок — только числа признаков глаз.

export const REPO = 'sardariangrigorii-lab/-hees';
// GitHub answers "Whoops, something went wrong!" to new-issue links with a long
// prefilled body, so the link stays short; bigger data goes through the clipboard.
const MAX_URL = 2500;

export interface ReportPoint {
  x: number;
  y: number;
  features: number[][];
}

export interface ReportInput {
  screen: { w: number; h: number; dpr: number };
  camera: { w: number; h: number } | null;
  cell: number;
  calibration: ReportPoint[];
  validation: ReportPoint[];
  validationMedians: number[];
  selection: unknown;
  accuracy: unknown;
  calibLog: unknown;
  /** оценки «следить за точкой»: выборы и близкие к выбору моменты */
  pursuit?: unknown;
  userAgent: string;
}

function pick<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(arr[Math.floor((i * arr.length) / n)]);
  return out;
}

/** Признаки округляются до 1e-4 и записываются целыми числами — так данные сжимаются в разы. */
export function compact(r: ReportInput, perPoint: number, lean = false) {
  const pts = (list: ReportPoint[]) =>
    list.map((p) => [Math.round(p.x), Math.round(p.y), pick(p.features, perPoint).map((f) => f.map((v) => Math.round(v * 1e4)))]);
  return {
    v: 3,
    t: new Date().toISOString(),
    scr: r.screen,
    cam: r.camera,
    cell: r.cell,
    sel: r.selection,
    vm: r.validationMedians.map((v) => Math.round(v)),
    acc: lean ? null : r.accuracy,
    log: lean ? null : r.calibLog,
    pur: lean ? null : r.pursuit ?? null,
    ua: r.userAgent,
    cal: pts(r.calibration),
    val: pts(r.validation),
  };
}

async function gzipBase64(text: string): Promise<string> {
  const CS = (globalThis as any).CompressionStream;
  if (!CS) return 'raw:' + btoa(unescape(encodeURIComponent(text)));
  const stream = new Blob([text]).stream().pipeThrough(new CS('gzip'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

function issueTitle(): string {
  return `Калибровка ${new Date().toLocaleString('ru-RU')}`;
}

function issueBody(data: string): string {
  return 'Данные калибровки из игры «Шахматы взглядом». Только числа признаков глаз, без видео.\n' +
    'Нажмите **Submit new issue** внизу, больше ничего делать не нужно.\n\n' +
    '```gaze-data\n' + data + '\n```\n';
}

function newIssueUrl(title: string, body?: string): string {
  return `https://github.com/${REPO}/issues/new?title=${encodeURIComponent(title)}` +
    (body === undefined ? '' : `&body=${encodeURIComponent(body)}`);
}

/** Строит ссылку на новую заявку; если данные не влезают в адрес, берёт меньше кадров на точку. */
export async function issueUrl(r: ReportInput): Promise<string> {
  const title = issueTitle();
  for (const lean of [false, true]) {
    for (const perPoint of [8, 6, 4, 3, 2, 1]) {
      const url = newIssueUrl(title, issueBody(await gzipBase64(JSON.stringify(compact(r, perPoint, lean)))));
      if (url.length <= MAX_URL) return url;
    }
  }
  throw new Error('данные не помещаются в ссылку');
}

/** Полные данные для вставки вручную и ссылка на пустую заявку. */
export async function issuePaste(r: ReportInput): Promise<{ url: string; body: string }> {
  const body = issueBody(await gzipBase64(JSON.stringify(compact(r, 16))));
  return { url: newIssueUrl(issueTitle()), body };
}

/** Текст для вставки в чат с Claude: все данные, без ограничения длины ссылки. */
export async function reportText(r: ReportInput): Promise<string> {
  const data = await gzipBase64(JSON.stringify(compact(r, 16)));
  return 'Данные калибровки «Шахматы взглядом» (только числа признаков глаз, без видео):\n' +
    '```gaze-data\n' + data + '\n```\n';
}
