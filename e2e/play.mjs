// Сквозная проверка в настоящем браузере: собранная игра, мышь вместо глаз и поддельная камера.
// Запуск: npm run build && node e2e/play.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = new URL('../dist/', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.task': 'application/octet-stream' };
const server = createServer(async (req, res) => {
  const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^\/+/, '') || 'index.html';
  try {
    const body = await readFile(join(root, p));
    res.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0);
const base = `http://localhost:${server.address().port}/`;
const out = new URL('./out/', import.meta.url).pathname;
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel:process.env.PLAYWRIGHT_CHANNEL || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '✓' : '✗'} ${msg}`);
  if (!ok) failed++;
};

async function lookAt(page, selector, ms) {
  const b = await page.locator(selector).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await page.waitForTimeout(ms);
}
const phase = (page) => page.evaluate(() => window.__game.phase);
// слежение: доска спокойная, пока не выбрана большая кнопка «Ходить» — следить за её светом, пока не включатся четверти
async function arm(page, off = { x: 0, y: 0 }) {
  await page.waitForSelector('#tile-go .pdot, .sector .pdot', { timeout: 25000 }).catch(() => {});
  for (let k = 0; k < 600 && !(await page.locator('.sector .pdot').count()); k++) {
    const b = await page.locator('#tile-go .pdot').boundingBox({ timeout: 200 }).catch(() => null);
    if (b) await page.mouse.move(b.x + b.width / 2 + off.x, b.y + b.height / 2 + off.y);
    await page.waitForTimeout(25);
  }
  await page.waitForTimeout(1300);
}

// 1. Ход конём b1–c3 прямым выбором, с одним изменением решения
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + '?mouse=1&dwell=600&zoom=never&ui=board');
  await page.waitForSelector('#sq-b1');
  await page.waitForTimeout(700);
  await lookAt(page, '#sq-b1', 1100);
  check((await phase(page)) === 'dest', 'взгляд на b1 выбирает коня');
  const dests = await page.locator('.sq.dest').evaluateAll((els) => els.map((e) => e.dataset.sq).sort());
  check(JSON.stringify(dests) === '["a3","c3"]', `подсвечены только a3 и c3 (${dests})`);
  await lookAt(page, '#sq-c3', 1100);
  check((await phase(page)) === 'confirm', 'взгляд на c3 просит подтверждения');
  check((await page.evaluate(() => window.__game.game.get('c3'))) == null, 'до подтверждения конь стоит на месте');
  await lookAt(page, '#btn-change', 1100);
  check((await phase(page)) === 'dest', '«Изменить» возвращает к выбору клетки');
  await lookAt(page, '#sq-c3', 1100);
  await lookAt(page, '#btn-confirm', 1700);
  check((await page.evaluate(() => window.__game.game.get('c3')?.type)) === 'n', 'после «Подтвердить» конь на c3');
  await page.waitForFunction(() => window.__game.game.history().length === 2, null, { timeout: 15000 });
  check(true, `бот ответил: ${await page.evaluate(() => window.__game.game.history()[1])}`);
  check((await phase(page)) === 'piece', 'снова ход белых');
  await page.screenshot({ path: out + 'game.png' });
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2. Шумный взгляд (ошибка ~70 px): выбор через увеличение четверти
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  await page.evaluate(() => {}).catch(() => {});
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=600&noise=70&ui=board');
  await page.waitForSelector('#sq-b1');
  await page.waitForTimeout(700);
  check((await page.isVisible('.quads')), 'при большой ошибке показан выбор четверти');
  await page.screenshot({ path: out + 'quadrants.png' });
  await lookAt(page, '#quad-2', 1600);
  check((await page.evaluate(() => window.__game.zoom)) === 2, 'взгляд на нижнюю левую четверть увеличивает её');
  await lookAt(page, '#sq-b1', 1800);
  check((await phase(page)) === 'dest', 'в увеличении выбран конь b1');
  await page.screenshot({ path: out + 'zoomed.png' });
  await lookAt(page, '#sq-c3', 1800);
  check((await phase(page)) === 'confirm' && (await page.evaluate(() => window.__game.dest)) === 'c3', 'в увеличении выбрана c3, несмотря на шум');
  await lookAt(page, '#btn-confirm', 1800);
  check((await page.evaluate(() => window.__game.game.get('c3')?.type)) === 'n', 'ход подтверждён');
  await page.close();
}

// 2б. Очень большая ошибка: выбор листанием тремя широкими зонами
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=600&noise=80&zoom=scan&ui=board');
  await page.waitForSelector('#sq-b1');
  await page.waitForTimeout(700);
  check(await page.isVisible('.scan'), 'режим листания включён');
  // первая фигура слева направо — пешка a2, затем конь b1
  const cur = () => page.locator('.sq.scan-cur').evaluate((e) => e.dataset.sq);
  const first = await cur();
  for (let i = 0; i < 8 && (await cur()) !== 'b1'; i++) await lookAt(page, '#scan-next', 1300);
  check((await cur()) === 'b1', `листание дошло до коня b1 (начало: ${first})`);
  await page.screenshot({ path: out + 'scan.png' });
  await lookAt(page, '#scan-pick', 1300);
  check((await phase(page)) === 'dest', '«Выбрать» выбирает коня');
  for (let i = 0; i < 4 && (await cur()) !== 'c3'; i++) await lookAt(page, '#scan-next', 1300);
  await page.mouse.move(1300, 780);
  await lookAt(page, '#scan-pick', 1300);
  check((await page.evaluate(() => window.__game.dest)) === 'c3', 'листанием выбрана c3');
  await page.close();
}

// 2в. Главный режим — плитки; ошибка взгляда 120 px (больше клетки) не мешает
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=700&noise=120');
  await page.waitForSelector('#tile-type-n');
  await page.waitForTimeout(800);
  await lookAt(page, '#tile-type-n', 3000);
  check(await page.isVisible('#tile-piece-b1'), 'плитка «Конь» открывает выбор коня');
  await lookAt(page, '#tile-piece-b1', 3000);
  check(await page.isVisible('#tile-move-c3'), 'плитка «Конь b1» показывает ходы');
  await page.mouse.move(1100, 300);
  await page.waitForTimeout(200);
  await lookAt(page, '#tile-move-c3', 3000);
  check((await phase(page)) === 'confirm', 'плитка «→ c3» просит подтверждения');
  await page.screenshot({ path: out + 'tiles-confirm.png' });
  await lookAt(page, '#tile-back', 3000);
  check((await phase(page)) === 'piece' && (await page.isVisible('#tile-move-c3')), '«Назад» возвращает к ходам коня');
  await lookAt(page, '#tile-move-c3', 3000);
  await lookAt(page, '#tile-confirm', 4500);
  check((await page.evaluate(() => window.__game.game.get('c3')?.type)) === 'n', `конь на c3 после «Подтвердить» (${await page.evaluate(() => window.__game.phase + ' ' + window.__game.game.history().join(' ') + ' ' + window.__flow.step + ' ' + [...document.querySelectorAll('.tile')].map((e) => e.id).join(','))})`);
  await page.waitForFunction(() => window.__game.game.history().length === 2, null, { timeout: 15000 });
  await page.waitForTimeout(300);
  check(await page.isVisible('#tile-type-p'), `бот ответил ${await page.evaluate(() => window.__game.game.history()[1])}, снова выбор фигуры`);
  await page.screenshot({ path: out + 'tiles.png' });
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2г. Новое: ход чёрных словами, «думаю», пауза с настройками, «Вернуть ход», крупные плитки слева
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=600');
  await page.waitForSelector('#tile-type-n');
  await page.waitForTimeout(800);
  // взгляд на доске: плитки ничего не выбирают
  await page.mouse.move(300, 400, { steps: 5 });
  await page.waitForTimeout(2500);
  check(await page.evaluate(() => window.__flow.step === 'type'), 'взгляд на доске ничего не выбирает («думаю»)');
  check(await page.locator('.viewport.thinking').count() === 1, 'на доске видна надпись «Думаете»');
  check(await page.isVisible('#tile-all'), 'после взгляда на доску справа фигуры рядом и «Все фигуры»');
  await page.click('#tile-all');
  for (const id of ['#tile-type-n', '#tile-piece-g1', '#tile-move-f3', '#tile-confirm']) {
    await page.mouse.move(300, 400, { steps: 3 });
    await page.waitForTimeout(450);
    await lookAt(page, id, 2900);
  }
  await page.waitForFunction(() => window.__game.game.history().length === 2 && window.__game.phase === 'piece', null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const news = await page.locator('.tiles-news').innerText().catch(() => '');
  check(/^Чёрные: /.test(news), `ход чёрных словами: «${news}»`);
  check(await page.locator('.arrow-line.bot').count() === 1, 'стрелка хода чёрных на доске');
  await lookAt(page, '#tile-pause', 2900);
  check((await phase(page)) === 'paused', 'пауза открывает настройки');
  await page.screenshot({ path: out + 'pause.png' });
  for (let i = 0; i < 4 && !(await page.isVisible('#tile-size')); i++) {
    await page.mouse.move(300, 400, { steps: 3 });
    await page.waitForTimeout(450);
    await lookAt(page, '#tile-more', 2900);
  }
  await lookAt(page, '#tile-size', 2900);
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('chess-gaze-profile')).size) === 4, 'плитка «Плитки» делает их крупнее (4 на экране)');
  await page.mouse.move(300, 400, { steps: 3 });
  await page.waitForTimeout(450);
  // крупные плитки: настройки паузы листаются по две
  for (let i = 0; i < 8 && !(await page.isVisible('#tile-undo')); i++) {
    await page.mouse.move(300, 400, { steps: 3 });
    await page.waitForTimeout(450);
    await lookAt(page, '#tile-more', 2900);
  }
  await lookAt(page, '#tile-undo', 2900);
  check(await page.evaluate(() => window.__game.game.history().length) === 0 && (await phase(page)) === 'piece', '«Вернуть ход» снимает свой ход и ответ');
  check(await page.locator('.tiles-grid[data-size="4"]').count() === 1 && (await page.locator('.tile').count()) <= 4, 'крупные плитки: не больше 4 на экране');
  await page.screenshot({ path: out + 'tiles-4.png' });
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2д. Замечания аудита: пауза переживает смену размера окна; бот не ответил — «Повторить»
{
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  // поток бота не загружается
  await page.route('**/*bot.worker*', (r) => r.abort());
  await page.goto(base + '?mouse=1&dwell=600');
  await page.waitForSelector('#tile-type-n');
  await page.mouse.move(200, 400);
  await page.click('#tile-pause');
  await page.mouse.move(200, 400);
  check((await phase(page)) === 'paused', 'пауза включена');
  await page.setViewportSize({ width: 1365, height: 768 });
  await page.waitForTimeout(800);
  check((await phase(page)) === 'paused' && (await page.isVisible('#tile-resume')), 'смена ширины окна не снимает паузу');
  await page.click('#tile-resume');
  for (const id of ['#tile-type-n', '#tile-piece-g1', '#tile-move-f3', '#tile-confirm']) {
    await page.click(id);
    await page.mouse.move(200, 400);
  }
  await page.waitForSelector('#tile-retry-bot', { timeout: 30000 });
  check(await page.evaluate(() => window.__game.game.get('f3')?.type === 'n'), 'бот не ответил: «Повторить» на экране, ход сохранён');
  await page.unroute('**/*bot.worker*');
  await page.click('#tile-retry-bot');
  await page.waitForFunction(() => window.__game.game.history().length === 2, null, { timeout: 15000 });
  check(true, `после «Повторить» чёрные ответили: ${await page.evaluate(() => window.__game.game.history()[1])}`);
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2е. Клавиатура, телефон в книжной ориентации, смена стороны плиток в паузе
{
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=600');
  await page.waitForSelector('#tile-type-n');
  await page.mouse.move(300, 400); // взгляд на доске — плитки ждут
  // Tab доходит до плитки, Enter её выбирает, фокус остаётся на плитках после перерисовки
  let tabs = 0;
  while (tabs < 10 && !(await page.evaluate(() => document.activeElement?.id === 'tile-type-n'))) {
    await page.keyboard.press('Tab');
    tabs++;
  }
  check(await page.evaluate(() => document.activeElement?.id === 'tile-type-n'), `Tab доходит до плитки «Кони» (${tabs} нажатий)`);
  await page.keyboard.press('Enter');
  check(await page.isVisible('#tile-piece-b1'), 'Enter выбирает плитку');
  check(await page.evaluate(() => document.activeElement?.classList.contains('tile')), 'фокус остаётся на плитках');
  // пауза на шаге выбора коня, смена стороны плиток — пауза и шаг сохраняются
  await page.click('#tile-piece-g1');
  await page.mouse.move(300, 400);
  await page.click('#tile-pause');
  await page.mouse.move(300, 400);
  await page.click('#tile-more');
  await page.click('#tile-side');
  await page.mouse.move(1000, 400);
  await page.waitForTimeout(300);
  check((await phase(page)) === 'paused', 'смена стороны плиток не снимает паузу');
  await page.click('#tile-resume');
  check(await page.isVisible('#tile-move-f3'), 'после «Продолжить» — тот же шаг: ходы коня g1');
  // книжная ориентация телефона
  await page.mouse.move(195, 150);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  const box = await page.locator('.tiles-side').boundingBox();
  const vp = await page.locator('.viewport').boundingBox();
  check(box.y > vp.y + vp.height && box.width > 300, `телефон: плитки под доской на всю ширину (${Math.round(box.width)} px)`);
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll('.tile-label')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent),
  );
  check(clipped.length === 0, `подписи не обрезаны (${clipped.join(', ')})`);
  await page.screenshot({ path: out + 'phone.png' });
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2ж. Камера запрещена: понятное сообщение и рабочая кнопка «Повторить»
{
  const b2 = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined});
  const ctx = await b2.newContext({ permissions: [] });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
  });
  await page.goto(base);
  await page.click('.start-big'); // главная: сначала большая кнопка «Старт»
  await page.waitForFunction(() => /Камера запрещена/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  const txt = await page.locator('.screen p.big').innerText();
  check(/Камера запрещена/.test(txt), `сообщение о запрете камеры: «${txt.slice(0, 40)}…»`);
  const btn = page.locator('button', { hasText: 'Повторить' });
  check((await btn.count()) === 1 && (await btn.isEnabled()), 'кнопка «Повторить» активна');
  await page.evaluate(() => {
    window.__asked = 0;
    navigator.mediaDevices.getUserMedia = () => (window.__asked++, Promise.reject(new DOMException('denied', 'NotAllowedError')));
  });
  await btn.click();
  await page.waitForTimeout(1500);
  check((await page.evaluate(() => window.__asked)) === 1, '«Повторить» снова запрашивает камеру');
  await b2.close();
}

// 2и. Идея Олены: задержать взгляд на части доски — справа фигуры рядом с этим местом
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=600');
  await page.waitForSelector('#tile-type-n');
  await lookAt(page, '#sq-g2', 2500);
  check(await page.isVisible('#tile-piece-g1') && (await page.locator('.tiles-grid .tile').count()) === 4, 'взгляд около g2 — справа 4 фигуры рядом, среди них конь g1');
  check((await page.locator('.sq.near').count()) === 4, 'эти фигуры отмечены на доске');
  await page.screenshot({ path: out + 'near.png' });
  await lookAt(page, '#tile-piece-g1', 2900);
  check(await page.isVisible('#tile-move-f3'), 'выбран конь g1 — его ходы');
  await page.mouse.move(300, 400, { steps: 3 });
  await page.waitForTimeout(450);
  await lookAt(page, '#tile-move-f3', 2900);
  await lookAt(page, '#tile-confirm', 2900);
  check(await page.evaluate(() => window.__game.game.get('f3')?.type === 'n'), 'ход Кf3 подтверждён');
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2к. Крупный режим: четверть доски взглядом, потом её фигуры крупными плитками
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('chess-gaze-profile', JSON.stringify({ size: 4, sizeManual: true }));
  });
  await page.goto(base + '?mouse=1&dwell=600&select=dwell');
  await page.waitForSelector('#sector-3');
  const bigBoard = (await page.locator('.viewport').boundingBox()).width;
  check((await page.locator('.sector').count()) === 2 && (await page.isVisible('#tile-pause')) && (await page.locator('.tile').count()) === 1, 'шаг 1: две нижние четверти доски и «Пауза», без советов');
  check(/^8 фигур/.test(await page.locator('#sector-3 .sector-label').innerText()), `в четверти написано верное число фигур: «${await page.locator('#sector-3 .sector-label').innerText()}»`);
  await page.screenshot({ path: out + 'big-sectors.png' });
  await lookAt(page, '#sector-3', 2900);
  await page.waitForSelector('#tile-back');
  for (let i = 0; i < 3 && !(await page.isVisible('#tile-piece-g1')); i++) await lookAt(page, '#tile-more', 2900);
  await page.waitForSelector('#tile-piece-g1');
  const smallBoard = (await page.locator('.viewport').boundingBox()).width;
  check(smallBoard < bigBoard * 0.75, `доска уменьшилась (${Math.round(bigBoard)} → ${Math.round(smallBoard)} px), плитки крупнее`);
  const tb = await page.locator('#tile-piece-g1').boundingBox();
  check((await page.locator('.tile').count()) <= 4 && tb.width > 300 && tb.height > 200, `фигуры четверти — крупные плитки ${Math.round(tb.width)}×${Math.round(tb.height)}`);
  await page.screenshot({ path: out + 'big-pieces.png' });
  await lookAt(page, '#tile-piece-g1', 2900);
  await page.waitForSelector('#tile-move-f3');
  // следующий выбор — после перевода взгляда (на доску)
  await lookAt(page, '.viewport', 600);
  await lookAt(page, '#tile-move-f3', 2900);
  await page.waitForSelector('#tile-confirm');
  await lookAt(page, '.viewport', 600);
  const cb = await page.locator('#tile-confirm').boundingBox();
  const bb = await page.locator('#tile-back').boundingBox();
  const vb = await page.locator('.viewport').boundingBox();
  // одна раскладка: «Назад» — всегда большой блок под доской, на всю её ширину
  check(bb.y >= vb.y + vb.height - 2 && bb.width >= vb.width * 0.95 && bb.height >= 150, `«Назад» — большой блок под доской (${Math.round(bb.width)}×${Math.round(bb.height)}), «Подтвердить» справа (${Math.round(cb.width)}×${Math.round(cb.height)})`);
  await page.screenshot({ path: out + 'big-confirm.png' });
  await lookAt(page, '#tile-confirm', 3800);
  check(await page.evaluate(() => window.__game.game.get('f3')?.type === 'n'), 'ход Кf3 подтверждён');
  await page.waitForFunction(() => window.__game.phase === 'piece', null, { timeout: 15000 });
  await page.waitForSelector('#tile-undo');
  check(await page.isVisible('#tile-undo'), 'после ответа чёрных — «Вернуть ход» на виду');
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2л. «Следить за светом»: мышь со сдвигом в 170 px следует за полоской — выбор всё равно верный
{
  const page = await browser.newPage({ viewport: { width: 1414, height: 787 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&noise=20');
  await page.waitForSelector('#tile-go .pdot');
  check(!(await page.locator('.sector').count()), 'пока думаете — доска спокойная, рядом большая «Ходить»');
  await arm(page, { x: -140, y: -90 });
  await page.waitForSelector('#sector-3 .pdot');
  // следить за полоской цели со сдвигом (как сдвинутая калибровка); true — цель пропала (выбор сделан)
  // true — выбрана именно эта цель (по записи выборов), иначе false
  const follow = async (sel, ms = 11000, off = { x: -140, y: -90 }) => {
    const id = await page.evaluate((s) => {
      const e = document.querySelector(s);
      return e.id.startsWith('edge-') ? e.id.slice(5) : e.id.startsWith('sector-') ? 'sector:' + e.id.slice(7) : e.id.replace(/^tile-/, '').replace('-', ':');
    }, sel);
    const n0 = await page.evaluate(() => (window.__session.pursuit ?? []).length);
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const picks = await page.evaluate((n) => (window.__session.pursuit ?? []).slice(n).filter((x) => x.pick).map((x) => x.pick), n0);
      if (picks.length) {
        if (picks[0] !== id) console.log(`  выбралось ${picks[0]} вместо ${id}`);
        return picks[0] === id;
      }
      const b = await page.locator(`${sel} .pdot`).boundingBox().catch(() => null);
      if (!b) return false;
      await page.mouse.move(b.x + b.width / 2 + off.x, b.y + b.height / 2 + off.y);
      await page.waitForTimeout(25);
    }
    return false;
  };
  const settle = () => page.waitForTimeout(1300);
  void settle;
  const st = () => page.evaluate(() => ({ ph: window.__game.phase, step: window.__flow.step, h: window.__game.game.history().length }));
  check((await page.locator('.pdot').count()) >= 3 && !(await page.isVisible('#tile-pause')) && (await page.isVisible('#tile-back')) && !(await page.isVisible('.edge:not([hidden])')),
    'на четвертях только четверти и «Назад», без «Паузы» и полос по краям');
  await page.mouse.move(300, 600, { steps: 3 });
  await page.waitForTimeout(3500);
  check((await st()).step === 'type', 'неподвижный взгляд ничего не выбирает');
  await page.screenshot({ path: out + 'pursuit-light.png' });
  check(await follow('#sector-3'), 'слежение за светом четверти выбирает её');
  await page.waitForSelector('#tile-back .pdot');
  await settle();
  check((await st()).step === 'piece', 'показаны фигуры четверти');
  {
    const n = await page.locator('.tiles-grid .tile').count();
    const pages = await page.evaluate(() => window.__flow.pages());
    void pages;
    const nc = await page.locator('.tiles-grid .tile:not(#tile-back)').count();
    check(nc <= 2 && (await page.isVisible('#tile-back')), `на экране не больше 2 вариантов и большой «Назад» (${nc}, всего ${n})`);
    if (await page.locator('#tile-grp-0').count()) {
      check(await follow('#tile-grp-0'), 'слежение выбирает половину');
      await settle();
      check(await follow('#tile-back'), '«Назад» из половины');
      await settle();
      check(await page.locator('#tile-grp-0').count() > 0, 'снова 2 половины');
    }
  }
  check(await follow('#tile-back'), 'слежение за «Назад» возвращает к четвертям');
  await settle();
  check((await st()).step === 'type', '«Назад» вернул к четвертям');
  if (await page.locator('#tile-go').count()) await arm(page, { x: -140, y: -90 });
  check(await follow('#sector-3'), 'снова четверть');
  await settle();
  const first = () => page.evaluate(() => '#' + document.querySelector('.tiles-grid .tile').id);
  for (let k = 0; k < 10 && !(await page.locator('#tile-confirm').count()); k++) {
    check(await follow(await first()), 'слежение выбирает половину / фигуру / поле');
    await settle();
  }
  await page.waitForSelector('#tile-confirm .pdot');
  await page.screenshot({ path: out + 'pursuit-confirm.png' });
  await settle();
  check(await follow('#tile-confirm'), 'слежение за «Подтвердить» делает ход');
  await page.waitForFunction(() => window.__game.game.history().length === 2, null, { timeout: 20000 });
  check(true, 'ход сделан слежением со сдвигом взгляда 170 px, чёрные ответили');
  check(await page.evaluate(() => (window.__session.pursuit ?? []).some((x) => x.pick === 'confirm')), 'оценки целей записаны в данные для Claude');
  await page.waitForSelector('#tile-go .pdot', { timeout: 20000 });
  check(await page.locator('.piece.ghost').count() <= 1, 'ход соперника — фигура едет плавно');
  await settle();
  check(await follow('#tile-pause'), 'слежение за «Пауза» открывает паузу');
  await settle();
  check((await st()).ph === 'paused', 'пауза открылась');
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2м. Настройка слежения на настоящих местах кнопок: свет по очереди вдоль краёв, четвертей и плиток
{
  const page = await browser.newPage({ viewport: { width: 1414, height: 787 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&noise=20&test=follow');
  await page.waitForSelector('.follow-trial .pdot');
  await page.screenshot({ path: out + 'follow-trial.png' });
  const t0 = Date.now();
  while (!(await page.evaluate(() => window.__followDone)) && Date.now() - t0 < 90000) {
    const b = await page.locator('.follow-trial .pdot').boundingBox().catch(() => null);
    // сдвиг взгляда, как у неточной калибровки (у краёв экрана — только по вертикали)
    // у верхнего и нижнего края — сдвиг только по вертикали, у боковых — только по горизонтали
    const vEdge = b && (b.x < 50 || b.x > 1360), hEdge = b && (b.y < 50 || b.y > 730);
    if (b) await page.mouse.move(b.x + b.width / 2 + (hEdge ? 0 : vEdge ? (b.x < 50 ? 15 : -15) : b.x > 1100 ? -70 : 70), b.y + b.height / 2 + (vEdge ? 0 : b.y < 50 ? 20 : b.y > 730 ? -20 : 50));
    await page.waitForTimeout(25);
  }
  const res = await page.evaluate(() => window.__session.followTrial);
  const prof = await page.evaluate(() => JSON.parse(localStorage.getItem('chess-gaze-profile')));
  const ids = Object.keys(res ?? {});
  check(ids.length === 8, `настройка прошла по 8 целям (4 четверти, 4 плитки) (${ids.join(', ')})`);
  check(ids.every((k) => res[k].own > 0.8 && res[k].own - res[k].other > 0.25), 'каждая цель узнаётся среди остальных: ' + ids.map((k) => `${k} ${res[k].own.toFixed(2)}/${res[k].other.toFixed(2)}`).join(', '));
  check(prof.edgeTuned && prof.edgeMin >= 0.6 && prof.purMin >= 0.6, `пороги подобраны: края ${prof.edgeMin}, плитки ${prof.purMin}`);
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 2н. Игра за чёрных: доска перевёрнута, первыми ходят белые (бот), ход едет плавно
{
  const page = await browser.newPage({ viewport: { width: 1414, height: 787 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?mouse=1&dwell=600');
  await page.waitForSelector('#tile-pause');
  await page.click('#tile-pause');
  for (let i = 0; i < 8 && !(await page.isVisible('#tile-color')); i++) await page.click('#tile-more');
  await page.click('#tile-color');
  let ghost = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    if (await page.locator('.piece.ghost').count()) ghost = true;
    if (ghost && await page.evaluate(() => window.__game.player === 'b' && window.__game.game.history().length === 1 && window.__game.phase === 'piece')) break;
    await page.waitForTimeout(50);
  }
  check(await page.evaluate(() => window.__game.player === 'b' && window.__game.game.history().length === 1), 'за чёрных: белые (бот) сходили первыми');
  check(await page.evaluate(() => document.querySelector('.board .sq').id === 'sq-h1'), 'доска перевёрнута: чёрные внизу');
  check(ghost, 'ход белых — фигура плавно едет по доске');
  await page.screenshot({ path: out + 'black.png' });
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 3. Настоящий конвейер камеры: модель загружается, кадры обрабатываются (на поддельной камере лица нет)
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base);
  await page.click('.start-big'); // главная: сначала большая кнопка «Старт»
  await page.waitForFunction(() => /Лицо не видно|Глаза/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
  const text = await page.locator('.screen p.big').innerText();
  check(/Лицо не видно/.test(text), `камера и модель работают, статус: «${text}»`);
  await page.screenshot({ path: out + 'setup.png' });
  // калибровка: кадры камеры должны продолжать приходить, когда экран настройки сменился
  const before = await page.evaluate(() => window.__stats.total);
  await page.click('button:text-is("Начать")');
  await page.waitForTimeout(4000);
  const after = await page.evaluate(() => window.__stats.total);
  check(after - before > 20, `во время калибровки кадры идут: ${after - before} за 4 с`);
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 4. Полный путь калибровки на искусственных признаках: 9 точек, проверка на 4 других, переход в игру
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // выбор задержкой взгляда — прежний путь с точками
  await page.addInitScript(() => { if (!location.search.includes('keep')) { localStorage.clear(); } });
  await page.goto(base + '?synthetic=1&dwell=700&select=dwell');
  await page.click('.start-big'); // главная: сначала большая кнопка «Старт»
  await page.mouse.move(700, 400);
  const until = Date.now() + 90000;
  while (Date.now() < until) {
    const d = page.locator('.calib-dot');
    if (await d.count()) {
      const b = await d.boundingBox().catch(() => null);
      if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    } else if (await page.locator('.halves').count()) break;
    else await page.mouse.move(700, 400 + Math.random());
    await page.waitForTimeout(100);
  }
  const cal = await page.evaluate(() => window.__calibration);
  check(!!cal && cal.medians.length === 4, `калибровка завершилась, проверено точек: ${cal?.medians.length}`);
  check(!!cal && cal.med < cal.cell * 0.6, `ошибка на независимых точках ${Math.round(cal?.med)} px при клетке ${cal?.cell} px`);
  await page.screenshot({ path: out + 'results.png' });
  await lookAt(page, '.half.primary', 4500); // первые 2 с после появления экрана выбор не засчитывается
  check((await page.evaluate(() => window.__game?.phase)) === 'piece', 'взгляд на «Играть» открывает партию');
  // следующий запуск: калибровка сохранена — только 2 точки проверки и сразу игра
  await page.evaluate(() => sessionStorage.setItem('keep', '1'));
  await page.goto(base + '?synthetic=1&dwell=700&keep=1&select=dwell');
  await page.click('.start-big'); // главная: сначала большая кнопка «Старт»
  const t0 = Date.now();
  let sawFull = false;
  while (Date.now() - t0 < 60000) {
    const d = page.locator('.calib-dot');
    if (await d.count()) {
      const b = await d.boundingBox().catch(() => null);
      if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    } else if (await page.locator('.halves').count()) { sawFull = true; break; }
    else await page.mouse.move(700, 400 + Math.random());
    if (await page.evaluate(() => !!window.__game)) break;
    await page.waitForTimeout(100);
  }
  const quick = await page.evaluate(() => window.__session.quickCheck);
  check(!sawFull && !!quick && (await page.evaluate(() => window.__game?.phase)) === 'piece', `повторный запуск: короткая проверка (${quick?.errs?.map(Math.round)} px) и сразу игра, за ${Math.round((Date.now() - t0) / 1000)} с`);
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

// 4а. Слежение (по умолчанию): точки, потом обвести кнопки по свету, выбрать цвет, играть
{
  const page = await browser.newPage({ viewport: { width: 1414, height: 787 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => localStorage.clear());
  await page.goto(base + '?synthetic=1');
  await page.click('.start-big'); // главная: сначала большая кнопка «Старт»
  await page.mouse.move(700, 400);
  const until = Date.now() + 200000;
  const tStart = Date.now();
  let sawDots = false, sawPicked = 0;
  while (Date.now() < until) {
    if (await page.locator('.calib-dot:visible').count() && !(await page.locator('.follow-trial').count())) {
      // сначала карта взгляда по точкам
      sawDots = true;
      const d = await page.locator('.calib-dot').boundingBox({ timeout: 200 }).catch(() => null);
      if (d) await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2);
      await page.waitForTimeout(60);
      continue;
    }
    if (await page.locator('.follow-trial .picked').count()) sawPicked++;
    const b = (await page.locator('.follow-trial .pdot').count()) ? await page.locator('.follow-trial .pdot').boundingBox({ timeout: 200 }).catch(() => null) : null;
    const tp = (await page.locator('.trial-pick').count()) ? await page.locator('.trial-target .pdot').boundingBox({ timeout: 200 }).catch(() => null) : null;
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    else if (tp) await page.mouse.move(tp.x + tp.width / 2, tp.y + tp.height / 2); // пробный выбор
    else if (await page.locator('.halves:not(.trial-pick)').count()) break;
    else await page.mouse.move(700, 400 + Math.random());
    await page.waitForTimeout(25);
  }
  console.log(`  настройка до выбора цвета: ${Math.round((Date.now() - tStart) / 1000)} с`);
  check(sawPicked > 20, `при настройке цель зеленеет, когда игра видит слежение (${sawPicked})`);
  check(sawDots && (await page.evaluate(() => !!localStorage.getItem('chess-gaze-calibration'))), 'карта взгляда по точкам построена и сохранена');
  const res = await page.evaluate(() => window.__session.followTrial);
  const ids = Object.keys(res ?? {});
  check(ids.length === 8 && ids.every((k) => res[k].own > 0.8), 'каждая цель узнаётся: ' + ids.map((k) => `${k} ${res[k].own.toFixed(2)}/${res[k].other.toFixed(2)}`).join(', '));
  const colors = page.locator('.halves .half');
  check(await colors.count()===2 && /белыми/i.test(await colors.nth(0).innerText()) && /чёрными/i.test(await colors.nth(1).innerText()), 'после настройки доступны обе стороны');
  await page.screenshot({ path: out + 'choose-color.png' });
  // «Чёрными» — следить за светом по рамке правой половины
  await page.waitForTimeout(2100);
  for (let k = 0; k < 400 && !/Играть/.test(await page.locator('.summary').innerText({ timeout: 200 }).catch(() => '')); k++) {
    const b = await page.locator('.half:not(.primary) .pdot').boundingBox({ timeout: 200 }).catch(() => null);
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(25);
  }
  check(/Играть чёрными/.test(await page.locator('.summary').innerText()), 'после выбора — подтверждение «Играть чёрными?» или «Назад»');
  await page.waitForTimeout(2100);
  for (let k = 0; k < 400 && !(await page.locator('.countdown').count()); k++) {
    const b = await page.locator('.half.primary .pdot').boundingBox({ timeout: 200 }).catch(() => null);
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(25);
  }
  await page.waitForSelector('.countdown', { timeout: 3000 }).catch(() => {});
  check(/^[321]$/.test(await page.locator('.countdown').innerText().catch(() => '')), 'отсчёт — только крупные цифры 3, 2, 1');
  await page.waitForFunction(() => window.__game?.player === 'b' && window.__game.game.history().length === 1, null, { timeout: 15000 }).catch(() => {});
  check(await page.evaluate(() => window.__game?.player === 'b' && window.__game.game.history().length === 1), 'взгляд на «Чёрными»: партия за чёрных, белые сходили');
  // в игре: «Ходить», потом проследить глазами за светом вокруг четверти доски — она выбирается
  await arm(page);
  const t1 = Date.now();
  const n0 = await page.evaluate(() => (window.__session.pursuit ?? []).length);
  const sid = await page.evaluate(() => document.querySelector('.sector .pdot')?.parentElement?.id);
  let picked = false;
  while (Date.now() - t1 < 15000 && !picked && sid) {
    const pk = await page.evaluate((n) => (window.__session.pursuit ?? []).slice(n).filter((x) => x.pick).map((x) => x.pick), n0);
    if (pk.length) { picked = pk[0] === 'sector:' + sid.slice(7); if (!picked) console.log('  выбралось', pk[0], 'вместо', sid); break; }
    const b = await page.locator(`#${sid} .pdot`).boundingBox().catch(() => null);
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(25);
  }
  check(picked, `в игре слежение за светом вокруг четверти выбирает её (${Math.round((Date.now() - t1) / 1000)} с)`);
  check(errors.length === 0, `нет ошибок на странице ${errors.join('; ')}`);
  await page.close();
}

await browser.close();
server.close();
console.log(failed ? `\nНе прошло проверок: ${failed}` : '\nВсе проверки прошли');
process.exit(failed ? 1 : 0);
