// Сквозной путь как у Олены: синтетические глаза (шум + моргания), мышь со сдвигом следит за светом
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const root = new URL('../dist/', import.meta.url).pathname;
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => { const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html'; try { const b = await readFile(join(root, p)); res.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); res.end(b); } catch { res.writeHead(404).end(); } }).listen(0);
const base = `http://localhost:${server.address().port}/`;
const out = new URL('./out/', import.meta.url).pathname; await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1414, height: 787 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e));
page.on('console', (m) => m.type() === 'error' && errors.push('console ' + m.text()));
let failed = 0; const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed++; };
const OFF = { x: 40, y: 30 };
async function followSel(sel, ms = 15000) {
  const n0 = await page.evaluate(() => (window.__session.pursuit ?? []).length);
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const picks = await page.evaluate((n) => (window.__session.pursuit ?? []).slice(n).filter((x) => x.pick).map((x) => x.pick), n0);
    if (picks.length) return picks[0];
    const b = (await page.locator(`${sel} .pdot`).count()) ? await page.locator(`${sel} .pdot`).first().boundingBox({ timeout: 200 }).catch(() => null) : null;
    if (!b) return null;
    await page.mouse.move(b.x + b.width / 2 + OFF.x, b.y + b.height / 2 + OFF.y);
    await page.waitForTimeout(25);
  }
  return null;
}
async function setupFlow(label) {
  // главная → «Старт» → отсчёт → точки → обвод → выбор цвета
  check(await page.isVisible('.start-big'), `${label}: главная с кнопкой «Старт»`);
  await page.click('.start-big');
  const digits = new Set(); let restarts = 0, last = null;
  const t0 = Date.now(); let sawDots = 0, sawTrial = false;
  while (Date.now() - t0 < 200000) {
    const d = await page.locator('p.big.digits').innerText({ timeout: 100 }).catch(() => null);
    if (d) { if (last !== null && Number(d) > Number(last)) restarts++; last = d; digits.add(d); }
    if (await page.locator('.follow-trial').count()) {
      sawTrial = true;
      const b = (await page.locator('.follow-trial .pdot').count()) ? await page.locator('.follow-trial .pdot').boundingBox({ timeout: 200 }).catch(() => null) : null;
      if (b) await page.mouse.move(b.x + b.width / 2 + OFF.x / 2, b.y + b.height / 2 + OFF.y / 2);
    } else if (await page.locator('.calib-dot:visible').count()) {
      sawDots++;
      const b = await page.locator('.calib-dot').boundingBox({ timeout: 200 }).catch(() => null);
      if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    } else if (await page.locator('.halves .pdot').count()) break;
    else await page.mouse.move(700, 400 + Math.random());
    await page.waitForTimeout(30);
  }
  check(restarts === 0, `${label}: отсчёт до калибровки один раз (цифры ${[...digits].join(',')}, повторов ${restarts})`);
  const quick = await page.evaluate(() => window.__session.quickCheck);
  check(sawDots > 0 && sawTrial, `${label}: точки${quick ? ' (короткая проверка ' + quick.errs.map(Math.round) + ' px)' : ''} и обвод кнопок`);
  const res = await page.evaluate(() => window.__session.followTrial ?? {});
  check(Object.keys(res).length === 8, `${label}: обвод 8 целей: ${Object.entries(res).map(([k, v]) => `${k} ${v.own.toFixed(2)}`).join(', ')}`);
  return quick;
}
async function pickColor(side) {
  await page.waitForTimeout(2100);
  const sel = side === 'b' ? '.half:not(.primary)' : '.half.primary';
  for (let k = 0; k < 600 && !(await page.locator('.countdown').count()); k++) {
    const b = await page.locator(`${sel} .pdot`).boundingBox({ timeout: 200 }).catch(() => null);
    if (b) await page.mouse.move(b.x + b.width / 2 + OFF.x, b.y + b.height / 2 + OFF.y);
    await page.waitForTimeout(25);
  }
  const seen = [];
  for (let k = 0; k < 50; k++) { const t = await page.locator('.countdown').innerText({ timeout: 100 }).catch(() => null); if (t && seen[seen.length - 1] !== t) seen.push(t); if (await page.evaluate(() => !!document.querySelector('.game'))) break; await page.waitForTimeout(100); }
  check(seen.join('') === '321' || seen.join('') === '21', `отсчёт перед партией: ${seen.join(' ')}`);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 8000 }).catch(() => {});
}
async function arm() {
  await page.waitForSelector('#tile-go .pdot, .sector .pdot', { timeout: 25000 }).catch(() => {});
  if (!(await page.locator('#tile-go').count())) return;
  check(!(await page.locator('.sector').count()), 'пока думаете — доска спокойная, только «Ходить»');
  check((await followSel('#tile-go')) === 'go', '«Ходить» включает четверти');
  await page.waitForTimeout(1300);
}
const st = () => page.evaluate(() => ({ ph: window.__game.phase, step: window.__flow.step, h: window.__game.game.history().length, player: window.__game.player }));
async function makeMove(label) {
  await page.waitForFunction(() => window.__game.phase === 'piece', null, { timeout: 25000 });
  await arm();
  const sid = await page.evaluate(() => document.querySelector('.sector .pdot').parentElement.id);
  const p1 = await followSel('#' + sid);
  check(p1 === 'sector:' + sid.slice(7), `${label}: четверть ${sid} (${p1})`);
  await page.waitForTimeout(1300);
  let s = await st();
  // фигура (может быть «Ещё»)
  const tid = await page.evaluate(() => document.querySelector('.tiles-grid .tile[id^="tile-grp"], .tiles-grid .tile[id^="tile-piece"], .tiles-grid .tile[id^="tile-move"]')?.id);
  const p2 = await followSel('#' + tid);
  check(!!p2 && p2 !== 'back', `${label}: плитка ${tid} (${p2})`);
  for (let k = 0; k < 8; k++) {
    await page.waitForTimeout(1300);
    s = await st();
    if (s.ph === 'confirm') break;
    const id = await page.evaluate(() => document.querySelector('.tiles-grid .tile[id^="tile-grp"], .tiles-grid .tile[id^="tile-move"], .tiles-grid .tile[id^="tile-piece"], .tiles-grid .tile[id^="tile-sector"]')?.id);
    if (!id) break;
    await followSel('#' + id);
  }
  check((await st()).ph === 'confirm', `${label}: дошли до «Подтвердить»`);
  await page.waitForTimeout(1300);
  const h0 = (await st()).h;
  const p3 = await followSel('#tile-confirm');
  check(p3 === 'confirm', `${label}: подтверждение (${p3})`);
  let ghost = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) { if (await page.locator('.piece.ghost').count()) ghost = true; const s2 = await st(); if (s2.h >= h0 + 2 && s2.ph === 'piece') break; await page.waitForTimeout(50); }
  check((await st()).h >= h0 + 2, `${label}: ход сделан, соперник ответил`);
  check(ghost, `${label}: фигуры едут плавно`);
}
// ---- первый запуск
await page.addInitScript(() => { if (!sessionStorage.getItem('keep')) localStorage.clear(); });
await page.goto(base + '?synthetic=1&blinks=1&snoise=0.006');
await setupFlow('первый запуск');
await page.screenshot({ path: out + 'j-color.png' });
await pickColor('b');
let s = await st();
await page.waitForFunction(() => window.__game.game.history().length === 1, null, { timeout: 15000 }).catch(() => {});
s = await st();
check(s.player === 'b' && s.h === 1, `за чёрных: белые сходили (${JSON.stringify(s)})`);
check(await page.evaluate(() => document.querySelector('.board .sq').id === 'sq-h1'), 'доска перевёрнута');
await page.screenshot({ path: out + 'j-game.png' });
await makeMove('ход 1');
// «Назад» на шаге фигур
await page.waitForFunction(() => window.__game.phase === 'piece', null, { timeout: 25000 });
await arm();
const sid = await page.evaluate(() => document.querySelector('.sector .pdot').parentElement.id);
await followSel('#' + sid);
await page.waitForTimeout(1300);
const pages = await page.evaluate(() => window.__flow.pages());
void pages;
const choices = await page.locator('.tiles-grid .tile:not(#tile-back)').count();
check(choices <= 2, `на экране не больше 2 вариантов (${choices}) и большой «Назад»`);
if (await page.locator('#tile-grp-0').count()) {
  const colored = await page.evaluate(() => [document.querySelectorAll('.sq.grp0').length, document.querySelectorAll('.sq.grp1').length]);
  check(colored[0] > 0 && colored[1] > 0, `группы видны на доске цветом (${colored})`);
  await page.screenshot({ path: out + 'j-halves.png' });
  check((await followSel('#tile-grp-0')) === 'grp:0', 'выбор половины');
  await page.waitForTimeout(1300);
  check((await followSel('#tile-back')) === 'back', '«Назад» — на шаг деления назад');
  await page.waitForTimeout(1300);
  check(await page.locator('#tile-grp-0').count() > 0, 'снова 2 половины');
}
check((await followSel('#tile-back')) === 'back', '«Назад» сработал');
await page.waitForTimeout(1300);
check((await st()).step === 'type', '«Назад» вернул к четвертям');
check(!(await page.locator('#tile-pause').count()), 'на четвертях нет «Паузы» сбоку');
check((await followSel('#tile-back')) === 'back', '«Назад» с четвертей — к спокойной доске');
await page.waitForTimeout(1300);
check(await page.isVisible('#tile-go') && !(await page.locator('.sector').count()), 'снова спокойная доска и «Ходить»');
// «Вернуть ход»
const h1 = (await st()).h;
const pu = await followSel('#tile-undo');
await page.waitForTimeout(1500);
check(pu === 'undo' && (await st()).h === h1 - 2, `«Вернуть ход» (${pu}, ходов ${h1} → ${(await st()).h})`);
// «Пауза» и новая партия
await page.waitForTimeout(1000);
check((await followSel('#tile-pause')) === 'pause', '«Пауза» сработала');
await page.waitForTimeout(1300);
check((await st()).ph === 'paused', 'пауза открылась');
for (let k = 0; k < 6 && !(await page.isVisible('#tile-new')); k++) { await followSel('#tile-more'); await page.waitForTimeout(1300); }
check((await followSel('#tile-new')) === 'new', '«Новая партия»');
await page.waitForTimeout(1300);
check((await followSel('#tile-new-yes')) === 'new-yes', 'подтверждение новой партии');
await page.waitForSelector('.halves .pdot', { timeout: 5000 }).catch(() => {});
check(await page.isVisible('.halves'), 'новая партия — снова выбор цвета');
await pickColor('w');
s = await st();
check(s.player === 'w' && s.h === 0, `за белых, партия с нуля (${JSON.stringify(s)})`);
await makeMove('ход за белых');
// ---- повторный запуск: 2 точки
await page.evaluate(() => sessionStorage.setItem('keep', '1'));
await page.goto(base + '?synthetic=1&blinks=1&snoise=0.006');
const q = await setupFlow('повторный запуск');
check(!!q, 'повторный запуск: только 2 точки проверки');
check(errors.length === 0, `ошибок в консоли нет ${errors.slice(0, 5).join(' | ')}`);
await browser.close(); server.close();
console.log(failed ? `\nНе прошло: ${failed}` : '\nВсе проверки прошли');
process.exit(failed ? 1 : 0);
