// Расшифровывает данные из заявки GitHub, созданной кнопкой «Отправить данные Claude».
// Запуск: node scripts/decode-report.mjs <номер заявки>   (нужен gh)
//      или node scripts/decode-report.mjs --file body.txt
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const arg = process.argv[2];
const body = arg === '--file'
  ? readFileSync(process.argv[3], 'utf8')
  : JSON.parse(execFileSync('gh', ['api', `repos/sardariangrigorii-lab/-hees/issues/${arg}`])).body;
const m = body.match(/```gaze-data\s+([\s\S]+?)```/);
if (!m) throw new Error('в заявке нет блока gaze-data');
const b64 = m[1].replace(/\s+/g, '');
const text = b64.startsWith('raw:') ? Buffer.from(b64.slice(4), 'base64').toString('utf8') : gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');
const data = JSON.parse(text);
const out = process.argv[4] ?? `report-${arg === '--file' ? 'file' : arg}.json`;
writeFileSync(out, JSON.stringify(data));
console.log(`сохранено в ${out}: точек калибровки ${data.cal.length}, проверки ${data.val.length}`);
