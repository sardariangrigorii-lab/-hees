// Start Vite or serve dist/ on localhost first. BASE_URL may include a deployment prefix.
// BASE_URL=http://localhost:4173/ PLAYWRIGHT_CHANNEL=chrome SHOTS_DIR=/tmp/gaze node e2e/gaze-views.mjs
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const base = (process.env.BASE_URL || process.argv[2] || 'http://localhost:4173/').replace(/\/?$/, '/');
const shots = process.env.SHOTS_DIR;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const sizes = { desktop: {width:1366,height:768}, mobile: {width:390,height:844} };
let failures = 0;
async function run(label, viewport, task) {
  const page = await browser.newPage({ viewport, locale:'ru-RU' });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  page.setDefaultTimeout(10000);
  try {
    await task(page);
    assert.deepEqual(errors, [], 'Unhandled page errors');
    console.log('PASS', label);
  } catch (e) {
    failures++;
    console.error('FAIL', label, e.message);
    await shot(page, 'failed-' + label).catch(() => {});
  } finally { await page.context().close(); }
}
async function shot(page, name) {
  if (!shots) return;
  await mkdir(shots, {recursive:true});
  await page.screenshot({path:join(shots, name + '.png'), fullPage:true});
}
async function open(page, path) {
  const res = await page.goto(new URL(path, base).href, {waitUntil:'domcontentloaded'});
  assert(res?.ok(), 'HTTP ' + res?.status() + ' for ' + path);
}
async function geometry(page, board, side, fitOneScreen = false) {
  await page.locator(board).waitFor({state:'visible'});
  await page.locator(side).waitFor({state:'visible'});
  const g = await page.evaluate(([b,s]) => {
    const rect = q => {
      const r = document.querySelector(q).getBoundingClientRect();
      return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};
    };
    return {board:rect(b), side:rect(s), width:innerWidth, height:innerHeight,
      scrollW:Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)};
  }, [board,side]);
  const b = g.board, s = g.side;
  assert(Math.abs(b.w-b.h)<3 && b.w >= Math.min(g.width*.50, 280), 'Board size ' + JSON.stringify(b));
  assert(b.x >= -1 && s.x >= -1 && b.right <= g.width+1 && s.right <= g.width+1 && g.scrollW<=g.width+1, 'Horizontal overflow ' + JSON.stringify(g));
  const ox = Math.min(b.right,s.right)-Math.max(b.x,s.x), oy = Math.min(b.bottom,s.bottom)-Math.max(b.y,s.y);
  assert(ox<=1 || oy<=1, 'Board intersects controls ' + JSON.stringify(g));
  if(fitOneScreen) assert(b.y>=-1 && s.y>=-1 && b.bottom<=g.height+1 && s.bottom<=g.height+1, 'Controls outside gaze area ' + JSON.stringify(g));
}
async function mockDenied(page) {
  await page.addInitScript(() => {
    const deny = async () => { window.__cameraDeniedChecks++; throw new DOMException('Denied by test','NotAllowedError'); };
    window.__cameraDeniedChecks = 0;
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:deny}});
  });
}
const academyRoutes = ['academy/gaze/index.html', 'academy/gaze/webeyetrack-0dc9140a16dc/index.html'];
async function academy(page, path, label) {
  await mockDenied(page);
  await open(page,path+'?play=manual');
  const cell = s => page.locator('#board [data-square="'+s+'"]');
  await cell('e2').waitFor();
  assert.equal(await page.locator('#board [role=gridcell]').count(),64);
  assert.equal(await cell('h1').evaluate(e=>e.classList.contains('dark')),false);
  await geometry(page,'#board','.panel');
  assert.equal(await page.evaluate(()=>window.__cameraDeniedChecks),0,'Manual mode requested camera');
  await shot(page,label+'-board');
  await cell('e2').focus();
  await page.keyboard.press('ArrowUp');
  assert.equal(await page.locator(':focus').getAttribute('data-square'),'e3');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await cell('e2').focus(); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter');
  const confirm = page.locator('#board-actions [data-action=confirm]');
  await confirm.waitFor({state:'visible'});
  assert.equal(await page.locator(':focus').getAttribute('data-action'),'confirm','Keyboard focus must reach confirmation');
  await shot(page,label+'-confirmation');
  await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.querySelector('#board [data-square=e4]')?.dataset.piece==='P' && /Чёрные сходили/.test(document.querySelector('#status').textContent));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('#board [data-square=e4]')?.dataset.piece==='P');
  await page.locator('#new-game').click();
  const restore = page.locator('#targets button[data-action=back]:visible');
  await restore.waitFor(); await restore.click();
  assert.equal(await cell('e4').getAttribute('data-piece'),'P');
  await page.locator('#start').click();
  await page.waitForFunction(()=>window.__cameraDeniedChecks>0 && /доступ к камере/i.test(document.querySelector('#status').textContent));
  assert.equal(await cell('e4').getAttribute('data-piece'),'P','Camera refusal must preserve position');
}
try {
  for(const [name,size] of Object.entries(sizes)) {
    for(const [i,path] of academyRoutes.entries()) {
      const label = name+'-academy-'+(i+1);
      await run(label,size,p=>academy(p,path,label));
    }
    for(const legacy of [false,true]) await run(name+(legacy?'-direct':'-tiles'),size,async page=>{
      await open(page,'?mouse=1'+(legacy?'&ui=board&zoom=never':''));
      await page.locator('.board .sq').first().waitFor();
      assert.equal(await page.locator('.board .sq').count(),64);
      await geometry(page,'.viewport',legacy?'.panel':'.tiles-side',true);
      assert.equal(await page.locator('#sq-h1').evaluate(e=>e.classList.contains('l')),true);
      await shot(page, name+(legacy?'-direct':'-tiles'));
      if(legacy) {
        await page.locator('#sq-e2').click();
        await page.locator('#sq-e4').click();
        await page.locator('#btn-confirm').click();
        await page.waitForFunction(()=>window.__game.game.history().length>=2);
      } else {
        const pause = page.getByText('Пауза',{exact:true}).filter({visible:true}).first();
        await pause.click();
        await page.getByText('Продолжить',{exact:true}).filter({visible:true}).first().waitFor();
        await geometry(page,'.viewport','.tiles-side',true);
        await shot(page,name+'-pause');
      }
    });
  }
  await run('academy-entry-navigation',sizes.desktop,async page=>{
    await mockDenied(page);
    await open(page,'academy/methods/library/gaze.html');
    await page.getByRole('link',{name:/Открыть инструкцию/}).click();
    await page.getByRole('link',{name:/Открыть шахматы взглядом/}).click();
    await page.locator('.start-big').waitFor();
    assert.equal(await page.locator('.sample-square').count(),64);
    const cells = await page.locator('.sample-square').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return Math.abs(r.width-r.height)}));
    assert(Math.max(...cells)<1.5,'Illustrated board must keep square fields');
    await page.getByRole('link',{name:/Доска WebEyeTrack/}).click();
    await page.locator('#board [data-square=e2]').waitFor();
    assert.equal(await page.evaluate(()=>window.__cameraDeniedChecks),0,'Opening the manual board requested the camera');
    await page.getByRole('link',{name:/Режим с огоньками/}).click();
    await page.locator('.start-big').waitFor();
  });
  await run('start-camera-denied',sizes.desktop,async page=>{
    await mockDenied(page);
    await open(page,'');
    assert.equal(await page.evaluate(()=>window.__cameraDeniedChecks),0);
    await shot(page,'home');
    await page.locator('.start-big').click();
    await page.getByRole('button',{name:'Повторить',exact:true}).waitFor();
    assert.match(await page.locator('#app').innerText(),/камера запрещена|доступ к камере/i);
    assert((await page.evaluate(()=>window.__cameraDeniedChecks))>0);
    await shot(page,'camera-denied');
  });
} finally { await browser.close(); }
if (failures) process.exitCode = 1;
