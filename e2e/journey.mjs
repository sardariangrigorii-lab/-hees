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
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined});
const page = await browser.newPage({ viewport: { width: 1414, height: 787 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror ' + e));
page.on('console', (m) => m.type() === 'error' && errors.push('console ' + m.text()));
let failed = 0; const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failed++; };
const OFF = { x: 40, y: 30 };
// правила, которые проверяются на каждом экране: не больше 3 огоньков, огонёк не быстрее 200 px/с
await page.addInitScript(() => {
  const inv = (window.__inv = { maxDots: 0, dotsAt: '', maxSpeed: 0, speedAt: '' });
  setInterval(() => {
    const dots = [...document.querySelectorAll('.pdot')].filter((d) => d.getClientRects().length && getComputedStyle(d).visibility !== 'hidden');
    const where = () => (document.querySelector('.tiles-step, .summary, .follow-note')?.textContent ?? '').slice(0, 60);
    if (dots.length > inv.maxDots) { inv.maxDots = dots.length; inv.dotsAt = where(); }
    for (const p of [window.__pur, window.__purH]) {
      for (const t of p?.targets ?? []) {
        if (t.shape !== 'rect' || !t.periodMs) continue;
        const v = (4 * (t.hw + t.hh) * 1000) / t.periodMs;
        if (v > inv.maxSpeed) { inv.maxSpeed = v; inv.speedAt = `${t.id} ${where()}`; }
      }
    }
  }, 250);
});
// SHOTS=1: снимки всех экранов для просмотра дизайна (каждый — один раз)
const shotsDone = new Set();
await mkdir(out + 'screens/', { recursive: true });
async function shot(name) {
  if (!process.env.SHOTS || shotsDone.has(name)) return;
  shotsDone.add(name);
  await page.screenshot({ path: out + 'screens/' + name + '.png' }).catch(() => {});
}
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
async function checkInv(label) {
  const inv = await page.evaluate(() => window.__inv);
  check(inv.maxDots <= 3, `${label}: на экране не больше 3 огоньков (было ${inv.maxDots}: ${inv.dotsAt})`);
  check(inv.maxSpeed <= 202, `${label}: огонёк не быстрее 200 px/с (самый быстрый ${Math.round(inv.maxSpeed)}: ${inv.speedAt})`);
}
async function setupFlow(label) {
  // главная → «Старт» → отсчёт → точки → обвод → выбор цвета
  check(await page.isVisible('.start-big'), `${label}: главная с кнопкой «Старт»`);
  await shot('01-home');
  await page.click('.start-big');
  const digits = new Set(); let restarts = 0, last = null;
  const t0 = Date.now(); let sawDots = 0, sawTrial = false, sawPick = false;
  while (Date.now() - t0 < 200000) {
    const d = await page.locator('p.big.digits').innerText({ timeout: 100 }).catch(() => null);
    if (d) await shot('02-countdown');
    if (d) { if (last !== null && Number(d) > Number(last)) restarts++; last = d; digits.add(d); }
    if (await page.locator('.follow-trial').count()) {
      sawTrial = true;
      if (await page.locator('.follow-trial .following').count()) await shot('04-trace');
      if (await page.locator('.follow-trial .trial-ok').count()) await shot('05-trace-done');
      const b = (await page.locator('.follow-trial .pdot').count()) ? await page.locator('.follow-trial .pdot').boundingBox({ timeout: 200 }).catch(() => null) : null;
      if (b) await page.mouse.move(b.x + b.width / 2 + OFF.x / 2, b.y + b.height / 2 + OFF.y / 2);
    } else if (await page.locator('.calib-dot:visible').count()) {
      sawDots++;
      if (sawDots > 20) await shot('03-dots');
      const b = await page.locator('.calib-dot').boundingBox({ timeout: 200 }).catch(() => null);
      if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    } else if (await page.locator('.trial-pick').count()) {
      // пробный выбор после настройки: следим за светом половины «Сюда»
      sawPick = true;
      await shot('05b-trial-pick');
      const t = await page.locator('.trial-target .pdot').boundingBox({ timeout: 200 }).catch(() => null);
      if (t) await page.mouse.move(t.x + t.width / 2 + OFF.x / 2, t.y + t.height / 2 + OFF.y / 2);
    } else if (await page.locator('.halves .pdot').count()) break;
    else await page.mouse.move(700, 400 + Math.random());
    await page.waitForTimeout(30);
  }
  check(restarts === 0, `${label}: отсчёт до калибровки один раз (цифры ${[...digits].join(',')}, повторов ${restarts})`);
  const quick = await page.evaluate(() => window.__session.quickCheck);
  check(quick ? !sawPick : sawPick && (await page.evaluate(() => !(window.__session.trialPick?.ok === false))), `${label}: пробный выбор ${quick ? 'не нужен (карта проверена)' : 'после новой настройки пройден'}`);
  check(sawDots > 0 && sawTrial, `${label}: точки${quick ? ' (короткая проверка ' + quick.errs.map(Math.round) + ' px)' : ''} и обвод кнопок`);
  const res = await page.evaluate(() => window.__session.followTrial ?? {});
  // повторный запуск с прошедшей проверкой — короткий обвод из 4 блоков
  const want = quick ? 4 : 8;
  check(Object.keys(res).length === want, `${label}: обвод ${want} целей: ${Object.entries(res).map(([k, v]) => `${k} ${v.own.toFixed(2)}`).join(', ')}`);
  return quick;
}
async function pickColor(side) {
  await page.waitForTimeout(2100);
  const follow = async (sel, until) => {
    for (let k = 0; k < 600 && !(await until()); k++) {
      const b = await page.locator(`${sel} .pdot`).boundingBox({ timeout: 200 }).catch(() => null);
      if (b) await page.mouse.move(b.x + b.width / 2 + OFF.x, b.y + b.height / 2 + OFF.y);
      await page.waitForTimeout(25);
    }
  };
  const summary = () => page.locator('.summary').innerText({ timeout: 200 }).catch(() => '');
  const want = side === 'b' ? 'чёрными' : 'белыми';
  // цвет как в прошлый раз — одним выбором; другой — «Другой цвет» и подтверждение
  const first = await page.locator('.half.primary').innerText({ timeout: 500 }).catch(() => '');
  if ((await summary()).includes('Играете ' + want) || first.toLowerCase().includes(want)) {
    check(true, `цвет как в прошлый раз (${want}) — одним выбором`);
  } else {
    await follow('.half:not(.primary)', async () => /Играть /.test(await summary()));
    check((await summary()).includes('Играть ' + want), `другой цвет с подтверждением: «Играть ${want}?» или «Назад»`);
    await page.waitForTimeout(400);
    await shot('06b-color-confirm');
    await page.waitForTimeout(1800);
  }
  await follow('.half.primary', () => page.locator('.countdown').count());
  const seen = [];
  for (let k = 0; k < 50; k++) { const t = await page.locator('.countdown').innerText({ timeout: 100 }).catch(() => null); if (t) await shot('07-countdown-game'); if (t && seen[seen.length - 1] !== t) seen.push(t); if (await page.evaluate(() => !!document.querySelector('.game'))) break; await page.waitForTimeout(100); }
  check(seen.join('') === '321' || seen.join('') === '21', `отсчёт перед партией: ${seen.join(' ')}`);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 8000 }).catch(() => {});
}
async function arm() {
  await page.waitForSelector('#tile-go .pdot, .sector .pdot', { timeout: 25000 }).catch(() => {});
  if (!(await page.locator('#tile-go').count())) return;
  check(!(await page.locator('.sector').count()), 'пока думаете — доска спокойная, только «Ходить»');
  await page.waitForTimeout(800);
  await shot('08-calm');
  check((await followSel('#tile-go')) === 'go', '«Ходить» включает четверти');
  await page.waitForTimeout(1300);
}
const st = () => page.evaluate(() => ({ ph: window.__game.phase, step: window.__flow.step, h: window.__game.game.history().length, player: window.__game.player }));
async function makeMove(label) {
  await page.waitForFunction(() => window.__game.phase === 'piece', null, { timeout: 25000 });
  await arm();
  await shot('09-quarters');
  // половина доски (если четвертей больше двух), потом четверть
  for (let k = 0; k < 2; k++) {
    if (!(await page.locator('.sector .pdot').count()) || (await st()).step !== 'type') break;
    const sid = await page.evaluate(() => document.querySelector('.sector .pdot').parentElement.id);
    const p1 = await followSel('#' + sid);
    check(p1 === 'sector:' + sid.slice(7), `${label}: ${Number(sid.slice(7)) >= 10 ? 'половина доски' : 'четверть'} ${sid} (${p1})`);
    await page.waitForTimeout(1300);
  }
  let s = await st();
  await page.waitForTimeout(600);
  await shot('10-pieces-halves');
  // фигура (может быть «Ещё»)
  const tid = await page.evaluate(() => document.querySelector('.tiles-grid .tile[id^="tile-grp"], .tiles-grid .tile[id^="tile-piece"], .tiles-grid .tile[id^="tile-move"]')?.id);
  const p2 = await followSel('#' + tid);
  check(!!p2 && p2 !== 'back', `${label}: плитка ${tid} (${p2})`);
  if (!p2 || p2 === 'back') console.log(JSON.stringify(await page.evaluate(() => ({ log: (window.__session.pursuit ?? []).slice(-6), tg: window.__pur.targets?.map((t) => [t.id, Math.round(t.cx), Math.round(t.cy), Math.round(t.hw), Math.round(t.hh), t.dir, +t.phase.toFixed(2), Math.round(t.periodMs)]) }))));
  for (let k = 0; k < 8; k++) {
    await page.waitForTimeout(1300);
    s = await st();
    if (s.ph === 'confirm') break;
    await page.waitForTimeout(600);
    if (s.step === 'piece') await shot('10b-pieces-last');
    if (s.step === 'move') await shot('11-squares');
    const id = await page.evaluate(() => document.querySelector('.tiles-grid .tile[id^="tile-grp"], .tiles-grid .tile[id^="tile-move"], .tiles-grid .tile[id^="tile-piece"], .tiles-grid .tile[id^="tile-sector"]')?.id);
    if (!id) break;
    await followSel('#' + id);
  }
  check((await st()).ph === 'confirm', `${label}: дошли до «Подтвердить»`);
  await page.waitForTimeout(1300);
  await shot('12-confirm');
  const h0 = (await st()).h;
  // «Подтвердить» — осторожная команда (взгляд у самой кнопки, удержание дольше); на медленной машине CI без GPU кадров меньше
  const p3 = await followSel('#tile-confirm', 30000);
  check(p3 === 'confirm', `${label}: подтверждение (${p3})`);
  let ghost = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 20000) { if (await page.locator('.piece.ghost').count()) { ghost = true; await shot('12b-opponent-move'); } const s2 = await st(); if (s2.h >= h0 + 2 && s2.ph === 'piece') break; await page.waitForTimeout(50); }
  check((await st()).h >= h0 + 2, `${label}: ход сделан, соперник ответил`);
  check(ghost, `${label}: фигуры едут плавно`);
}
// ---- первый запуск
await page.addInitScript(() => { if (!sessionStorage.getItem('keep')) localStorage.clear(); });
await page.goto(base + '?synthetic=1&blinks=1&snoise=0.006');
await setupFlow('первый запуск');
await page.screenshot({ path: out + 'j-color.png' });
await page.waitForTimeout(2200);
await shot('06-color');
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
await page.waitForSelector('.sector .pdot', { timeout: 10000 }).catch(async () => {
  console.log('нет четвертей:', JSON.stringify(await st()), await page.evaluate(() => [...document.querySelectorAll('.tile, .sector')].map((e) => e.id + ':' + e.textContent.slice(0, 30)).join(' | ')));
  await page.screenshot({ path: out + 'no-sectors.png' });
});
for (let k = 0; k < 2; k++) {
  if (!(await page.locator('.sector .pdot').count()) || (await st()).step !== 'type') break;
  const sid = await page.evaluate(() => document.querySelector('.sector .pdot').parentElement.id);
  await followSel('#' + sid);
  await page.waitForTimeout(1300);
}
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
// с четвертей половины — к половинам, оттуда — к спокойной доске
for (let k = 0; k < 3 && !(await page.locator('#tile-go').count()); k++) {
  check((await followSel('#tile-back')) === 'back', `«Назад» ${k + 1}`);
  await page.waitForTimeout(1300);
}
check(await page.isVisible('#tile-go') && !(await page.locator('.sector').count()), 'снова спокойная доска и «Ходить»');
// голова ушла от места настройки — выбор на паузе и крупная подсказка, куда вернуться
await page.evaluate(() => { window.__headShift = 0.3; });
await page.waitForTimeout(1500);
check(await page.isVisible('.head-warn') && /вправо/.test(await page.locator('.head-warn').innerText()), '«Верните голову чуть вправо», выбор на паузе');
await shot('08b-head-warn');
await page.evaluate(() => { window.__headShift = 0; });
await page.waitForTimeout(1100); // подсказка уходит после 0,5 с на месте (не мигает на границе)
check(!(await page.isVisible('.head-warn')), 'голова на месте — подсказка исчезла');
// «Вернуть ход»
const h1 = (await st()).h;
check(!(await page.locator('#tile-undo').count()), 'на спокойной доске только «Ходить» и «Пауза»');
check((await followSel('#tile-pause')) === 'pause', '«Вернуть ход» — через «Паузу»');
await page.waitForTimeout(1300);
const pu = await followSel('#tile-undo');
await page.waitForTimeout(1500);
check(pu === 'undo' && (await st()).h === h1 - 2, `«Вернуть ход» (${pu}, ходов ${h1} → ${(await st()).h})`);
// «Пауза» и новая партия
await page.waitForTimeout(1000);
check((await followSel('#tile-pause')) === 'pause', '«Пауза» сработала');
await page.waitForTimeout(1300);
check((await st()).ph === 'paused', 'пауза открылась');
await page.waitForTimeout(600);
await shot('13-pause');
for (let k = 0; k < 8 && !(await page.isVisible('#tile-new')); k++) { await followSel('#tile-more'); await page.waitForTimeout(1300); }
check((await followSel('#tile-new')) === 'new', '«Новая партия»');
await page.waitForTimeout(1300);
await shot('14-new-game-confirm');
check((await followSel('#tile-new-yes')) === 'new-yes', 'подтверждение новой партии');
await page.waitForSelector('.halves .pdot', { timeout: 5000 }).catch(() => {});
check(await page.isVisible('.halves'), 'новая партия — снова выбор цвета');
await pickColor('w');
s = await st();
check(s.player === 'w' && s.h === 0, `за белых, партия с нуля (${JSON.stringify(s)})`);
await makeMove('ход за белых');
await checkInv('первый запуск');
// ---- повторный запуск: 2 точки
await page.evaluate(() => sessionStorage.setItem('keep', '1'));
await page.goto(base + '?synthetic=1&blinks=1&snoise=0.006');
const q = await setupFlow('повторный запуск');
check(!!q, 'повторный запуск: только 2 точки проверки');
check(/незаконченная партия/.test(await page.locator('.summary').innerText().catch(() => '')), 'повторный запуск: первым — «Продолжить» незаконченную партию');
await page.waitForTimeout(2100);
for (let k = 0; k < 600 && !(await page.locator('.countdown').count()); k++) {
  const b = await page.locator('.half.primary .pdot').boundingBox({ timeout: 200 }).catch(() => null);
  if (b) await page.mouse.move(b.x + b.width / 2 + OFF.x, b.y + b.height / 2 + OFF.y);
  await page.waitForTimeout(25);
}
await page.waitForFunction(() => !!window.__game, null, { timeout: 8000 }).catch(() => {});
await page.waitForTimeout(500);
const sc = await st().catch(() => null);
check(!!sc && sc.player === 'w' && sc.h >= 2, `«Продолжить»: та же партия за белых (${JSON.stringify(sc)})`);
await checkInv('повторный запуск');
check(errors.length === 0, `ошибок в консоли нет ${errors.slice(0, 5).join(' | ')}`);
await browser.close(); server.close();
console.log(failed ? `\nНе прошло: ${failed}` : '\nВсе проверки прошли');
process.exit(failed ? 1 : 0);
