import { phoneLink } from "./phone-link.js";
import { TableViews } from "./table-views.js";
import { GAME_CONFIG } from "./studio-drive.js";
import { telemetry, instruments } from "./cockpit.js";
import { showDents } from "./damage.js";
import { PostFX, wanted as wowWanted } from "./postfx.js"; // [ТЗ3 REN-01] ?wow=1
import { DrivingCamera, views, paintRadar } from "./driving-camera.js";
import * as T from "three";
import { catalog, buildModel } from "./models.js";
import { buildScene, buildArena } from "./arena.js";
import { Broadcast } from "./broadcast.js";
import { init, Heat, modes, dt, paceFactors } from "./world.js";
import { Effects, Sound } from "./effects.js";
const $ = (id) => document.getElementById(id),
  V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
  sound = new Sound();
let renderer,
  scene,
  studio,
  sun,
  arena,
  model,
  heat,
  effects,
  selected = 0,
  mode = 3,
  phase = "boot",
  owners = [],
  pads = new Map(),
  touches = [],
  keys = new Set(),
  parties = [],
  totals = [],
  round = 1,
  matchOver = false,
  lastResult,
  gameTime = 0,
  last = 0,
  acc = 0,
  noticeTill = 0,
  nextUi = 0,
  nextMotor = 0,
  coast = 0,
  goAt = 0,
  liveCamera = "chase";
const driverCamera = new DrivingCamera();
let postfx = null;
let lastRadar = 0,
  lastCam = null;
// [ТЗ3 BUG-10 / CAM-02] Пружинная тряска камеры: демпфированный осциллятор 18 Гц, ζ = 0,35.
// Только картинка: в симуляцию не пишет, детерминизм не затрагивает.
const shake = { x: 0, y: 0, vx: 0, vy: 0, on: true, last: -9 };
try {
  shake.on = localStorage.getItem("tts_shake") !== "0";
} catch (e) {}
function kickShake(p, n, cam) {
  if (!shake.on || n < 0.8) return;
  const now = performance.now() / 1000;
  const amp = Math.min(0.06, 0.018 * n) * (now - shake.last < 0.9 ? 0.45 : 1);
  shake.last = now;
  const a = Math.atan2(p.z - (cam?.position.z || 0), p.x - (cam?.position.x || 0));
  shake.vx += Math.cos(a) * amp * 60;
  shake.vy += amp * 45;
}
function stepShake(d) {
  const w = 2 * Math.PI * 18,
    z = 0.35;
  for (const k of ["x", "y"]) {
    const v = "v" + k;
    shake[v] += (-w * w * shake[k] - 2 * z * w * shake[v]) * d;
    shake[k] += shake[v] * d;
  }
}
let classicRhino = false;
let macroYaw = 0.48,
  macroTilt = 0.85,
  macroZoom = 1,
  macroSlot = 0,
  orbit = null,
  lastRotate = 0,
  seatLayout = [],
  pending = null,
  poses = [],
  review = 0,
  lastSample = -1,
  liveState = null;
const lens = new T.PerspectiveCamera(36, 1, 0.04, 140);
const formats = ["Дуэль", "2 × 2", "3 × 3", "Каждый за себя"];
const broadcast = new Broadcast();
let lostPads = new Map(),
  linkTill = 0,
  linkPhase = "live";
const format = (n) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
function buttons(list) {
  const el = $("actions");
  el.replaceChildren();
  list.forEach(([label, action, main]) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.className = main ? "primary" : "minor";
    b.onclick = action;
    el.append(b);
  });
}
function modal(tag, title, body, acts) {
  $("eyebrow").textContent = tag;
  $("modalTitle").textContent = title;
  $("body").innerHTML = body;
  buttons(acts);
  $("overlay").hidden = false;
  $("actions").querySelector("button")?.focus({ preventScroll: true });
}
function syncMuteButtons() {
  $("sound").textContent = sound.muted ? "Звук выкл." : "Звук вкл.";
  const f = $("fightMute");
  if (f) {
    f.textContent = sound.muted ? "🔇" : "🔊";
    f.setAttribute("aria-label", sound.muted ? "Включить звук" : "Выключить звук");
  }
}
function hide() {
  $("overlay").hidden = true;
}
function notice(s, sec = 1.6) {
  $("announce").textContent = s;
  noticeTill = gameTime + sec;
}
const personal = new TableViews(), phones = new Map(), invites = new Map();
let hitStop=0, captureTick=0, nextPhoneState=0;
const carKey = s=>s.toLowerCase().replaceAll(" ","_");
const relay=phoneLink(m=>{
  if(m.t==="offline"){for(const i of phones.keys())if(owners[i]==="phone")owners[i]=null;phones.clear();invites.clear();if(heat)renderSeats();return;}
  if(!heat)return;
  if(m.t==="invite"){invites.set(m.s-1,m.invite);renderSeats();return;}
  if(m.t==="invitations"){invites.clear();for(const i of m.invitations)invites.set(i.s-1,i);renderSeats();return;}
  const i=m.s-1;if(!heat.bots[i])return;
  if(m.t==="join"){
    if(owners[i]!==null && !["phone","keyboard"].includes(owners[i]) || phase!=="grid"&&!phones.has(i)){relay.send({t:"seat",s:m.s,error:"Это место уже занято"});return;}
    phones.set(i,{name:m.name,b:0,x:0,y:0,at:0});claim(i,"phone");
    relay.send({t:"seat",s:m.s,mode:phase==="grid"?"pick":"fight",car:carKey(heat.bots[i].stats.name)});return;
  }
  const pad=phones.get(i);if(!pad||owners[i]!=="phone")return;
  if(m.t==="leave"){phones.delete(i);owners[i]=null;personal.choices[i]=0;renderSeats();return;}
  if(m.t==="disconnect"){pad.x=pad.y=pad.b=0;pad.at=0;
    setTimeout(()=>{if(heat && phones.get(i)===pad&&!pad.at){phones.delete(i);owners[i]=null;personal.choices[i]=0;relay.send({t:"release",s:i+1});renderSeats();}},10000);return;}
  if(m.t==="pick" && phase==="grid"){const id=catalog.findIndex(c=>carKey(c.name)===m.m);if(id>=0)pickSeat(i,id-parties[i]);}
  if(m.t==="ready"&&phase==="grid"){pad.ready=true;renderSeats();}
  if(m.t==="in"){if((m.b&16)&&!(pad.b&16))personal.cycle(i);pad.x=m.x;pad.y=m.y;pad.b=m.b;pad.at=performance.now();}
});
function phoneMode(mode){
  for(const i of phones.keys())relay.send({t:"seat",s:i+1,mode,car:carKey(heat.bots[i].stats.name),
    win:heat.bots[i].live,score:totals.join(" — ")});
}
function select(i) {
  selected = i;
  $("rhinoVersion").hidden = i !== 2;
  $("rhinoVersion").textContent = classicRhino
    ? "Показать новую"
    : "Показать исходную";
  $("rhinoVersion").setAttribute(
    "aria-label",
    classicRhino
      ? "Исходная модель Rhino. Показать новую"
      : "Новая модель Rhino. Показать исходную",
  );
  const stats = catalog[i];
  document.documentElement.style.setProperty("--accent", stats.color);
  for (const [el, text] of Object.entries({
    name: stats.name,
    class: stats.type,
    desc: stats.desc,
    mass: format(stats.mass),
    speed: format(stats.speed * paceFactors[Number($("pace").value)]),
    weapon: stats.weapon,
    skill: stats.skill,
    modelNo: "Модель " + String(i+1).padStart(2,"0") + " / " + catalog.length,
  }))
    $(el).textContent = text;
  [...$("roster").children].forEach((b, j) =>
    b.setAttribute("aria-pressed", j === i),
  );
  if (studio) {
    if (model) studio.remove(model.g);
    model = buildModel(i, classicRhino);
    studio.add(model.g);
    model.g.scale.setScalar(1.48);
    if(i>=6&&!orbit){macroTilt=.49;macroYaw=.70;}
  }
}
function help() {
  modal(
    "Управление",
    "Как играть",
    "<p>Вытолкни центр машины за белую линию или удержи соперника на крыше три секунды. За чертой есть асфальтовый выбег.</p><p><b>Куда таранить.</b> В центр борта — чтобы сдвинуть соперника. Ближе к углу — чтобы развернуть. На носу Jackal и Rhino стоит наклонный клин: при быстром встречном ударе на него можно взлететь.</p><p><b>Клавиатура.</b> WASD или стрелки — ехать. Пробел — оружие, E — умение, Shift — турбо, R — самопереворот у Mantis и Bull. За машиной и с капота держите ↑ для разгона. ↓ тормозит, затем включает задний ход. ←/→ рулят. В ангаре доступны три уровня скорости. Передачи D1–D3 переключаются автоматически. 1–4 выбирают камеры, C переключает их по кругу. Esc — пауза.</p><p><b>За столом.</b> Нажмите «Занять» у своего края. Круг — движение, A — оружие, B — умение, T — турбо, Y — самопереворот. Можно одновременно рулить и нажимать кнопки.</p><p><b>Геймпад.</b> Нажмите A в расстановке, чтобы занять место. LB/RB меняют машину, Start первого пульта начинает раунд или ставит игру на паузу. Левый стик — движение от своего края, A/B/X/Y — оружие, умение, турбо и самопереворот.</p><p>Запись мотора — <a href='https://opengameart.org/content/car-engine-loop-96khz-4s' target='_blank' rel='noopener'>Car Engine Loop, qubodup</a>, <a href='https://creativecommons.org/licenses/by/3.0/' target='_blank' rel='noopener'>CC BY 3.0</a>. Адаптирована в моно, скорость и фильтр меняются в игре. Записи металла — <a href='https://opengameart.org/content/27-metal-audio-samples-sfx' target='_blank' rel='noopener'>Black Lodge Games</a> (CC0).</p>",
    [["Понятно", hide, true]],
  );
}
function configureSun(garage) {
  const x = garage ? 42 : 0,
    r = garage ? 3 : 14;
  sun.position.set(x - (garage ? 3 : 7), garage ? 6 : 13, garage ? 4 : 8);
  sun.target.position.set(x, 0, 0);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r });
  sun.shadow.camera.updateProjectionMatrix();
  scene.updateMatrixWorld(true);
}
function layout(n) {
  return n === 2
    ? [
        [50, 93, 0],
        [50, 7, 180],
      ]
    : n === 4
      ? [
          [26, 93, 0],
          [74, 93, 0],
          [74, 7, 180],
          [26, 7, 180],
        ]
      : [
          [26, 93, 0],
          [74, 93, 0],
          [96, 50, -90],
          [74, 7, 180],
          [26, 7, 180],
          [4, 50, 90],
        ];
}
function titleOwner(s) {
  if (owners[s] === "phone") return (phones.get(s)?.name || "Телефон")+(phones.get(s)?.ready?" ✓":"");
  return owners[s] === "keyboard"
    ? "Клавиши"
    : owners[s] === "touch"
      ? "Сенсор"
      : typeof owners[s] === "number"
        ? "Геймпад " + (owners[s] + 1)
        : "Бот";
}
function seatName(s) {
  return catalog[heat.bots[s].id].name;
}
function claim(s, type) {
  if (!heat || !["grid", "count", "live", "pause"].includes(phase)) return;
  if (typeof owners[s] === "number") pads.delete(owners[s]);
  owners[s] = type;
  if (typeof type === "number") pads.set(type, s);
  if (owners.filter((x) => x != null).length > 1) setView("table");
  resetTouch(s);
  renderSeats();
}
function resetTouch(s) {
  touches[s] = { x: 0, z: 0, a: false, b: false, boost: false, self: false };
}
function resetInput() {
  keys.clear();
  for (let i = 0; i < touches.length; i++) resetTouch(i);
  document.querySelectorAll(".hold").forEach((e) => e.classList.remove("hold"));
}
function bindPad(pad, s) {
  let id = null;
  function move(e) {
    if (id !== e.pointerId) return;
    const r = pad.getBoundingClientRect(),
      x = (e.clientX - r.left - r.width / 2) / (r.width * 0.42),
      z = (e.clientY - r.top - r.height / 2) / (r.height * 0.42),
      mag = Math.max(1, Math.hypot(x, z));
    touches[s].x = x / mag;
    touches[s].z = z / mag;
  }
  pad.onpointerdown = (e) => {
    if (id !== null) return;
    id = e.pointerId;
    pad.setPointerCapture(id);
    pad.classList.add("hold");
    move(e);
  };
  pad.onpointermove = move;
  pad.onlostpointercapture = () => {
    id = null;
    touches[s].x = 0;
    touches[s].z = 0;
    pad.classList.remove("hold");
  };
}
function pickSeat(s, step = 1) {
  if (phase !== "grid") return;
  const next = (parties[s] + step + catalog.length) % catalog.length,
    other = parties.indexOf(next);
  if (other >= 0) parties[other] = parties[s];
  parties[s] = next;
  newHeat(true);
}
function renderSeats() {
  for (let s = 0; s < touches.length; s++) resetTouch(s);
  const shelf = $("seats");
  shelf.replaceChildren();
  $("markers").replaceChildren();
  heat.bots.forEach((b, s) => {
    const [x, y, a] = seatLayout[s],
      e = document.createElement("section");
    e.className = "seat";
    e.dataset.side = s;
    e.style.cssText =
      "left:" +
      x +
      "%;top:" +
      y +
      "%;--angle:" +
      a +
      "deg;--sc:" +
      b.stats.color;
    e.innerHTML =
      '<div class="label"><strong></strong><span class="info"></span></div>';
    e.querySelector("strong").textContent =
      "P" +
      (s + 1) +
      " · " +
      (mode === 1 || mode === 2
        ? s % 2
          ? "Синие"
          : "Янтарь"
        : b.stats.name.split(" ").pop());
    if (mode === 1 || mode === 2)
      e.querySelector("strong").textContent +=
        " · " + b.stats.name.split(" ").pop();
    if (!b.live) e.classList.add("elim");
    if (owners[s] === "touch") {
      const p = document.createElement("div");
      p.className = "pad";
      p.setAttribute("aria-label", "Движение игрока " + (s + 1));
      e.prepend(p);
      bindPad(p, s);
      const box = document.createElement("div");
      box.className = "seatActions";
      for (const [k, l] of [
        ["a", "A"],
        ["b", "B"],
        ["boost", "T"],
        ["self", "Y"],
      ]) {
        if (k === "self" && ![3,5,6,8,9,11].includes(b.id)) continue;
        const bt = document.createElement("button");
        bt.className = "seatAction";
        bt.textContent = l;
        bt.onpointerdown = (ev) => {
          bt.setPointerCapture(ev.pointerId);
          touches[s][k] = true;
          bt.classList.add("hold");
        };
        bt.onlostpointercapture = () => {
          touches[s][k] = false;
          bt.classList.remove("hold");
        };
        box.append(bt);
      }
      e.append(box);
    } else if (owners[s] == null || owners[s] === "keyboard") {
      const btn = document.createElement("button");
      btn.className = "join";
      btn.textContent = owners[s] === "keyboard" ? "Сенсор" : "Занять";
      btn.onclick = () => claim(s, "touch");
      e.append(btn);
    }
    if (phase === "grid") {
      const pick = document.createElement("button");
      pick.className = "join pick";
      pick.setAttribute("aria-label", "Выбор машины P" + (s + 1));
      pick.title = "Сменить машину";
      pick.textContent = "↻";
      pick.onclick = () => pickSeat(s);
      e.append(pick);
    }
    if (phase === "grid" && (mode === 1 || mode === 2))
      e.querySelector(".label strong").title = seatName(s);
    if(phase==="grid" && invites.has(s) && (owners[s]==null||owners[s]==="keyboard")){
      const a=document.createElement("a");a.href=invites.get(s).url;a.target="_blank";a.rel="noreferrer";a.className="seatQr";
      const img=new Image();img.src=invites.get(s).qr;img.alt="Пульт P"+(s+1);a.append(img);e.append(a);
    }
    if(owners[s]!=null && phase==="live" && personal.mode!=="arena"){
      const v=document.createElement("button");v.className="seatAction viewSeat";v.textContent="Вид";v.onclick=()=>personal.cycle(s);e.append(v);
    }
    shelf.append(e);
    const mark = document.createElement("div");
    mark.className = "marker";
    mark.style.setProperty("--sc", b.stats.color);
    $("markers").append(mark);
  });
  for (const [index, panel] of [...shelf.children].entries())
    panel.dataset.owned = String(owners[index] != null);
  hud();
}
function hud() {
  if (!heat) return;
  const rem = Math.max(0, Math.ceil(heat.time - heat.t));
  $("round").textContent = formats[mode] + " · Раунд " + round;
  $("time").textContent =
    heat.t > heat.time
      ? "Овертайм"
      : Math.floor(rem / 60) + ":" + String(rem % 60).padStart(2, "0");
  const focused = focusBot();
  const speedKmh = (b) => {
    const v = b.body.linvel();
    return Math.round(3.6 * Math.hypot(v.x, v.z));
  };
  const gearName = (b) => {
    const f = heat.pose(b).f,
      v = b.body.linvel();
    return f.x * v.x + f.z * v.z < -0.5 ? "R" : "D" + b.gear;
  };
  instruments($("combatInstruments"),focused,telemetry(focused,heat));
  $("dashGear").textContent = gearName(focused);
  $("dashSpeed").textContent = speedKmh(focused);
  $("dashRpm").style.transform = "scaleX(" + focused.rpm + ")";
  [...$("seats").children].forEach((e, i) => {
    const b = heat.bots[i];
    e.classList.toggle("elim", !b.live);
    e.querySelector(".info").textContent = b.live
      ? titleOwner(i) +
        " · T" +
        b.turbo +
        (owners[i] != null && phase === "live" && liveCamera === "table"
          ? " · " + gearName(b) + " · " + speedKmh(b) + " км/ч"
          : "") +
        (b.heat >= 40 ? " · " + Math.floor(b.heat) + "°" : "")
      : "Выбыл · " +
        (mode === 3 && !heat.closed
          ? totals[i] +
            b.bonus +
            ([10, 7, 5, 3, 2, 1][heat.count - 1 - heat.outs.indexOf(b)] || 0)
          : totals[i]);
  });
}
function enter() {
  sound.start();
  hide();
  mode = Number($("mode").value);
  round = 1;
  matchOver = false;
  totals = Array(modes[mode].count).fill(0);
  parties = [
    selected,
    ...catalog.map((_, j) => j).filter((j) => j !== selected),
  ].slice(0, modes[mode].count);
  lostPads.clear();
  pIndexLock.clear();
  owners = Array(parties.length).fill(null);
  owners[0] = "keyboard";
  personal.reset();phones.clear();invites.clear();relay.send({t:"match",n:parties.length});
  pads.clear();
  seatLayout = layout(parties.length);
  setView("chase");
  if (arena && arena.r !== modes[mode].r) {
    scene.remove(arena.g);
    arena.g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    arena = null;
  }
  if (!arena) arena = buildArena(scene, modes[mode].r);
  arena.g.visible = true;
  studio.visible = false;
  configureSun(false);
  document.body.classList.add("combat");
  $("fight").hidden = false;
  newHeat(true);
}
function grid() {
  phase = "grid";
  renderSeats();
  notice("Займите места за столом");
  noticeTill = Infinity;
  $("announce").style.pointerEvents = "auto";
  $("announce").replaceChildren();
  const button = document.createElement("button");
  button.className = "primary";
  button.textContent = "Начать раунд →";
  button.onclick = countdown;
  $("announce").append(button);
  const note = document.createElement("small");
  note.style.cssText =
    "display:block;margin:7px auto;color:#dee4d6;font-size:12px";
  note.textContent = "Занять — сенсор · A — подключить пульт · ↻ — машина";
  $("announce").append(note);
}
function countdown() {
  sound.start();
  resetInput();
  $("announce").style.pointerEvents = "none";
  phase = "count";phoneMode("fight");
  for (const p of typeof navigator.getGamepads === "function" ? readPads() : [])
    pIndexLock.set(
      p.index,
      new Set([0, 1, 2, 3].filter((i) => p.buttons[i]?.pressed)),
    );
  renderSeats();
  goAt = gameTime + 3;
  pending = -1;
}
function newHeat(first) {
  sound.stopFriction();
  if (heat) heat.dispose();
  effects.clear();
  historyFX = []; hitStop=0;captureTick=0;
  reviewCursor = 0;
  lastSample = -1;
  poses = [];
  coast = 0;
  touches = [];
  for (let i = 0; i < owners.length; i++) resetTouch(i);
  heat = new Heat(
    scene,
    mode,
    parties,
    (kind, p, n, b, dir) => {
      const burst = effects.event(kind, p, n, b, dir);
      sound.fx(kind, p, n, b, burst);
      if (phase === "live") rememberEffect(kind, p, n, b, dir);
      if(phase==="live" && kind==="hit" && n>=GAME_CONFIG.hitStopSeverity)hitStop=GAME_CONFIG.hitStopTicks;
      if (kind === "break" || kind === "hit") {
        react(p, n);
        kickShake(p, n, lastCam); // [ТЗ3 BUG-10]
      }
    },
    outcome,
    result,
    paceFactors[Number($("pace").value)],
  );
  heat.onScrape=(key,mode,p,n,d,b)=>{sound.friction(key,mode,p,n);if(mode!=="end"&&n>.3){effects.sparks.emit(p,d,n,true);if(phase==="live")rememberEffect("scrape",p,n,b,d);}};
  heat.onJolt = (bot, power) => {
    const pad = owners[bot.s];
    if(pad==="phone")relay.send({t:"hap",s:bot.s+1,e:power>.5?"spinner_bite":"hit_taken"});
    if (typeof pad !== "number") return;
    try {
      navigator
        .getGamepads()
        [pad]?.vibrationActuator?.playEffect("dual-rumble", {
          duration: 45 + 65 * power,
          strongMagnitude: power,
          weakMagnitude: power * 0.58,
        })
        ?.catch(() => {});
    } catch {}
  };
  for (const b of heat.bots) b.mounts = b.m.parts.map((p) => p.matrix.clone());
  driverCamera.key = "";
  for (const b of heat.bots) {
    let top = 0.25;
    for (const p of b.m.parts) {
      if (p.geometry?.boundingBox)
        top = Math.max(
          top,
          p.position.y + p.geometry.boundingBox.max.y - 0.204,
        );
    }
    b.roofHeight = top;
  }
  renderSeats();
  if (first) grid();
  else countdown();
}
function react(p, n) {
  if (!arena) return;
  const a = (Math.atan2(p.x, p.z) + Math.PI * 2) % (Math.PI * 2);
  const idx = (Math.round((a - 0.32) / (Math.PI / 3)) + 6) % 6;
  for (let k = 0; k < 6; k++) {
    const dist = Math.min((idx - k + 6) % 6, (k - idx + 6) % 6);
    if (dist < 3) {
      const s = arena.sectors[k];
      s.userData.react = gameTime + dist * 0.12;
      s.userData.amp = n / (1 + dist);
    }
  }
}
function outcome(b, why, k) {
  b.exitT = heat.t;
  b.exitVisualTime = gameTime;
  b.exitReason =
    why === "Выезд за линию"
      ? why + (k ? " · вытолкнул " + k.stats.name : " · самостоятельный выезд")
      : why;
  const msg =
    "P" + (b.s + 1) + " · " + b.stats.name + " — " + b.exitReason.toLowerCase();
  notice(
    msg +
      (mode === 3 && k && k.team !== b.team ? "\n+2 · " + k.stats.name : ""),
    2.4,
  );
  sound.cheer(Math.min(1, Math.max(-1, b.rig.position.x / 10)));
  react(b.rig.position, 2);
  hud();
}
function result(r) {
  lastResult = r;
  if (mode === 3) {
    r.ranked.forEach(
      (b, i) => (totals[b.s] += [10, 7, 5, 3, 2, 1][i] + b.bonus),
    );
    matchOver = round >= 3;
  } else if (!r.draw) {
    const t = r.ranked[0].team;
    for (const b of heat.bots) if (b.team === t) totals[b.s]++;
    matchOver = Math.max(...totals) >= 2;
  }
  const title = r.draw
    ? "Переигровка"
    : mode === 0 || mode === 3
      ? r.ranked[0].stats.name + " побеждает"
      : (r.ranked[0].team ? "Синие" : "Янтарь") + " побеждают";
  notice(
    title +
      (heat.outs.length ? " · " + heat.outs.at(-1).exitReason : "") +
      "\n" +
      (mode === 3
        ? "Очки: " + totals.join(" · ")
        : "Счёт " + totals[0] + " — " + totals[1]),
    4,
  );
  sound.tone(470, 760, 0.5, 0.16);
  hud();
  phase = "settle";
  coast = 0;
}
function resultPanel() {
  phoneMode("result");
  phase = "result";
  const r = lastResult;
  let table =
    mode === 3
      ? [...heat.bots].sort((a, b) => totals[b.s] - totals[a.s])
      : r.ranked;
  const rows = table
    .map(
      (b, i) =>
        '<div class="resultLine"><span style="color:' +
        b.stats.color +
        '">P' +
        (b.s + 1) +
        " · " +
        b.stats.name +
        "</span><b>" +
        totals[b.s] +
        (mode === 3 ? " очк." : " поб.") +
        "</b></div>",
    )
    .join("");
  const title = r.draw
    ? "Переигровка"
    : matchOver && mode === 3
      ? table
          .filter((b) => totals[b.s] === totals[table[0].s])
          .map((b) => b.stats.name)
          .join(" / ")
      : mode === 1 || mode === 2
        ? (r.ranked[0].team ? "Синие" : "Янтарь") + " победили"
        : r.ranked[0].stats.name;
  modal(
    matchOver
      ? "Матч завершён"
      : (r.byControl ? "По контролю арены · Раунд " : "Результат · Раунд ") +
          round,
    title,
    rows,
    [
      [
        matchOver ? "Реванш" : "Следующий раунд",
        () => {
          hide();
          if (matchOver) {
            round = 1;
            totals.fill(0);
            matchOver = false;
          } else if (!r.draw || mode === 3) round++;
          newHeat(false);
        },
        true,
      ],
      ["Повтор", startReview],
      ["В ангар", leave],
    ],
  );
}
function leave() {
  relay.send({t:"match",n:0});personal.reset();phones.clear();invites.clear();
  broadcast.close();
  restorePose();
  hide();
  resetInput();
  if (heat) {
    heat.dispose();
    heat = null;
  }
  effects.clear();
  sound.drive();sound.stopFriction();
  phase = "garage";
  if (arena) arena.g.visible = false;
  studio.visible = true;
  configureSun(true);
  $("fight").hidden = true;
  document.body.classList.remove("combat");
  $("announce").replaceChildren();
  select(selected);
}
let pausedFrom = null;
function pauseGame() {
  if (phase === "pause") {
    resume();
    return;
  }
  if (!["live", "count", "grid"].includes(phase)) return;
  pausedFrom = phase;
  phase = "pause";
  resetInput();
  sound.drive();sound.stopFriction();
  // [ТЗ3 BUG-09/10/03] В паузе: громкость, звук, тряска камеры, окно зрителей и полный экран.
  modal(
    "За столом",
    "Пауза",
    `<p>Места и положение машин сохранены.</p>
     <div class="pauseOpts">
       <label>Громкость <input type="range" id="pVol" min="0" max="100" value="${Math.round(sound.volume * 100)}"></label>
       <label><input type="checkbox" id="pMute" ${sound.muted ? "checked" : ""}> Без звука</label>
       <label><input type="checkbox" id="pShake" ${shake.on ? "checked" : ""}> Тряска камеры</label>
       <div class="pauseRow"><button class="minor" id="pCast">Зрителям ↗</button><button class="minor" id="pFull">Экран ⛶</button></div>
     </div>`,
    [
      ["Продолжить", resume, true],
      ["В ангар", leave],
    ],
  );
  $("pVol").oninput = (e) => {
    sound.start();
    sound.setVolume(e.target.value / 100);
  };
  $("pMute").onchange = (e) => {
    sound.start();
    sound.mute(e.target.checked);
    syncMuteButtons();
  };
  $("pShake").onchange = (e) => {
    shake.on = e.target.checked;
    try {
      localStorage.setItem("tts_shake", shake.on ? "1" : "0");
    } catch (err) {}
  };
  $("pCast").onclick = () => $("cast").click();
  $("pFull").onclick = () => $("full").click();
}
function resume() {
  hide();
  resetInput();
  phase = pausedFrom;
  last = performance.now();
  acc = 0;
}
function seatVector(s, x, z) {
  const a = (seatLayout[s][2] * Math.PI) / 180;
  return {
    x: x * Math.cos(a) - z * Math.sin(a),
    z: x * Math.sin(a) + z * Math.cos(a),
  };
}
let padPrev = new Map(),
  padButtons = new Map(),
  pIndexLock = new Map();
function readPads() {
  let all = [];
  try {
    all = Array.from(navigator.getGamepads?.() || []).filter(Boolean);
  } catch {}
  for (const [id, s] of [...pads])
    if (!all.some((p) => p.index === id)) {
      if (["live", "count", "linkwait"].includes(phase)) {
        if (phase !== "linkwait") {
          linkPhase = phase;
          linkTill = performance.now() + 10000;
          phase = "linkwait";
          resetInput();
          sound.drive();sound.stopFriction();
        }
        lostPads.set(id, s);
      } else {
        owners[s] = null;
        renderSeats();
      }
      pads.delete(id);
    }
  if (phase === "linkwait") {
    for (const [id, s] of [...lostPads])
      if (all.some((p) => p.index === id)) {
        pads.set(id, s);
        owners[s] = id;
        lostPads.delete(id);
      }
    if (!lostPads.size || performance.now() >= linkTill) {
      for (const [id, s] of lostPads) owners[s] = null;
      lostPads.clear();
      phase = linkPhase;
      resetInput();
      renderSeats();
      notice("Игра продолжается", 0.8);
    } else {
      notice(
        "Пульт отключён · P" +
          [...lostPads.values()].map((s) => s + 1).join(", P") +
          "\nДо передачи боту: " +
          Math.ceil((linkTill - performance.now()) / 1000) +
          " с",
        2,
      );
      return all;
    }
  }
  for (const p of all) {
    const press = p.buttons[0]?.pressed;
    if (
      phase === "grid" &&
      !pads.has(p.index) &&
      press &&
      !padPrev.get(p.index)
    ) {
      let s = owners.findIndex((o) => o == null);
      if (s < 0) s = owners.findIndex((o) => o === "keyboard");
      if (s >= 0) claim(s, p.index);
    }
    padPrev.set(p.index, press);
    const old = padButtons.get(p.index) || [],
      cur = p.buttons.map((b) => b.pressed);
    padButtons.set(p.index, cur);
    const s = pads.get(p.index);
    if(s!==undefined&&phase==="live"&&cur[8]&&!old[8])personal.cycle(s);
    if (s !== undefined && phase === "grid") {
      if (cur[4] && !old[4]) pickSeat(s, -1);
      if (cur[5] && !old[5]) pickSeat(s, 1);
    }
    if (
      p.index === Math.min(...pads.keys()) &&
      s !== undefined &&
      cur[9] &&
      !old[9]
    ) {
      if (phase === "grid") countdown();
      else if (phase === "live" || phase === "pause") pauseGame();
    }
  }
  return all;
}
function controls() {
  const all = readPads();
  return owners.map((o, s) => {
    if (o == null) return null;
    if (o === "phone") {const p=phones.get(s);if(!p||performance.now()-p.at>350)return {};return {...drivingInput(s,p.x,-p.y),a:!!(p.b&1),b:!!(p.b&2),boost:!!(p.b&4),self:!!(p.b&8)};}
    if (o === "touch") {
      const c = touches[s],
        angle = (-seatLayout[s][2] * Math.PI) / 180;
      const x = c.x * Math.cos(angle) - c.z * Math.sin(angle),
        z = c.x * Math.sin(angle) + c.z * Math.cos(angle);
      return { ...c, ...drivingInput(s, personal.active(s)?c.x:x, personal.active(s)?c.z:z) };
    }
    if (o === "keyboard") {
      const has = (...k) => k.some((x) => keys.has(x));
      return {
        ...drivingInput(
          s,
          Number(has("ArrowRight", "KeyD")) - Number(has("ArrowLeft", "KeyA")),
          Number(has("ArrowDown", "KeyS")) - Number(has("ArrowUp", "KeyW")),
        ),
        a: has("Space"),
        b: has("KeyE"),
        boost: has("ShiftLeft", "ShiftRight"),
        self: has("KeyR"),
      };
    }
    const p = all.find((p) => p.index === o);
    if (!p) return null;
    const dead = (x) => (Math.abs(x || 0) < 0.14 ? 0 : x);
    const lock = pIndexLock.get(o);
    const down = (i) => {
      const held = !!p.buttons[i]?.pressed;
      if (!held) lock?.delete(i);
      return held && !lock?.has(i);
    };
    return {
      ...drivingInput(s, dead(p.axes[0]), dead(p.axes[1])),
      a: down(0),
      b: down(1),
      boost: down(2),
      self: down(3),
    };
  });
}
function stateSnapshot() {
  return {
    bots: heat.bots.map((b) => ({
      p: b.rig.position.clone(),
      q: b.rig.quaternion.clone(),
      live: b.live,
      visible: b.m.parts.map((p) => p.parent === b.m.g),
      bends: b.m.parts.map(p=>p.buckle?[p.rotation.x,p.rotation.z]:null),
      rolls: b.m.wheels.map((w) => w.rotation.x),
      travel: b.m.wheels.map((w) => w.userData.compression ?? 0),
      rot: b.m.tools.map((x) => x.rotation.clone()),
    })),
    time: heat.t,
    radius: heat.r,
    parts: heat.pieces.map((d) => ({
      o: d.obj,
      p: d.obj.position.clone(),
      q: d.obj.quaternion.clone(),
    })),
  };
}
let historyFX = [],
  reviewCursor = 0;
function rememberEffect(kind, p, n, b, dir) {
  historyFX.push({ time: heat.t, kind, p: p.clone(), n, b, dir: dir?.clone() });
  while (historyFX.length && historyFX[0].time < heat.t - 7) historyFX.shift();
}
function startReview() {
  if (poses.length < 2) return;
  hide();
  phase = "replay";
  effects.clear();
  reviewCursor = historyFX.findIndex((e) => e.time >= poses[0].time - 0.05);
  if (reviewCursor < 0) reviewCursor = historyFX.length;
  review = 0;
  liveState = stateSnapshot();
  notice("Повтор · боковая камера", 99);
  $("seats").hidden = true;
  $("markers").hidden = true;
  $("cam").textContent = "Закрыть повтор";
}
function setPose(frame, next = frame, fraction = 0) {
  heat.replayRadius = T.MathUtils.lerp(frame.radius, next.radius, fraction);
  heat.bots.forEach((b, i) => {
    showDents(b, T.MathUtils.lerp(frame.time, next.time, fraction));
    const a = frame.bots[i];
    const z = next.bots[i];
    b.rig.position.copy(a.p).lerp(z.p, fraction);
    b.rig.quaternion.copy(a.q).slerp(z.q, fraction);
    b.shadow.position.set(b.rig.position.x, 0.019, b.rig.position.z);
    b.m.wheels.forEach((w, j) => {
      if (w.parent === b.m.g)
        w.rotation.x = T.MathUtils.lerp(a.rolls[j], z.rolls[j], fraction);
    });
    heat.showSuspension(
      b,
      a.travel.map((v, j) => T.MathUtils.lerp(v, z.travel[j], fraction)),
    );
    b.m.parts.forEach((part,j)=>{if(part.buckle && part.parent===b.m.g){const rot=a.bends[j]??[part.buckle.x,part.buckle.z],to=z.bends[j]??rot;part.rotation.x=T.MathUtils.lerp(rot[0],to[0],fraction);part.rotation.z=T.MathUtils.lerp(rot[1],to[1],fraction);}});
    b.m.tools.forEach((x, j) => {
      if (x.parent === b.m.g) x.rotation.copy(a.rot[j]);
    });
  });
  for (const d of heat.pieces) d.obj.visible = false;
  for (const d of frame.parts) {
    d.o.visible = true;
    const other = next.parts.find((k) => k.o === d.o) ?? d;
    d.o.position.copy(d.p).lerp(other.p, fraction);
    d.o.quaternion.copy(d.q).slerp(other.q, fraction);
  }
  for (const d of heat.pieces) {
    if (d.anchor && frame.time < d.birth) {
      d.obj.visible = true;
      d.anchor.updateWorldMatrix(true, false);
      const matrix = d.anchor.matrixWorld.clone().multiply(d.home);
      matrix.decompose(d.obj.position, d.obj.quaternion, d.obj.scale);
    }
  }
  // A part detached after this frame is reconstructed at its original mount for the replay.
  heat.bots.forEach((b, i) => {
    b.rig.updateMatrixWorld(true);
    b.m.parts.forEach((p, j) => {
      if (p.parent === b.m.g || !frame.bots[i].visible[j]) return;
      const ref = b.mounts?.[j];
      if (ref) {
        const m = new T.Matrix4().multiplyMatrices(b.m.g.matrixWorld, ref);
        m.decompose(p.position, p.quaternion, p.scale);
        p.visible = true;
      }
    });
  });
}
function restorePose() {
  if (liveState) {
    setPose(liveState);
    liveState = null;
  }
  $("seats").hidden = false;
  $("markers").hidden = false;
  setView(liveCamera);
}
function endReview() {
  restorePose();
  notice("", 0);
  resultPanel();
}
function focusBot() {
  const driver =
    heat.bots.find((b) => owners[b.s] === "keyboard") ||
    heat.bots.find((b) => owners[b.s] != null);
  if (driver && (driver.live || heat.closed || heat.t - driver.exitT < 2.5))
    return driver;
  return (
    heat.bots.find((b) => owners[b.s] != null && b.live) ||
    heat.bots.find((b) => b.live) ||
    heat.bots[0]
  );
}
function setView(id) {
  liveCamera = id;
  driverCamera.key = "";
  $("cam").textContent = views.find((v) => v[0] === id)[1] + " ▾";
  $("cam").dataset.view = id;
  $("camMenu").hidden = true;
  $("cam").setAttribute("aria-expanded", "false");
  for (const b of $("camMenu").children)
    b.setAttribute("aria-pressed", b.dataset.view === id);
}
function cameraChoice() {
  if (phase === "replay") {
    endReview();
    return;
  }
  if (!["grid", "count", "live"].includes(phase)) return;
  $("camMenu").hidden = !$("camMenu").hidden;
  $("cam").setAttribute("aria-expanded", String(!$("camMenu").hidden));
}
function switchCamera(id) {
  if (!["grid", "count", "live"].includes(phase)) return;
  setView(id);
}
function drivingInput(s, x, z) {
  if (
    personal.active(s) || heat.bots[s] === focusBot() &&
    (liveCamera === "chase" || liveCamera === "hood")
  ) {
    const q = heat.bots[s].rig.quaternion,
      f = V(0, 0, 1).applyQuaternion(q);
    f.y = 0;
    f.normalize();
    return {
      x: -f.x * z - f.z * x,
      z: -f.z * z + f.x * x,
      driverView: true,
      steer: x,
      gas: -z,
    };
  }
  return seatVector(s, x, z);
}
function sizing() {
  const c = $("view"),
    w = c.clientWidth,
    h = c.clientHeight;
  if (!w || !h) return false;
  const pr = renderer.getPixelRatio();
  if (Math.abs(c.width - w * pr) > 1 || Math.abs(c.height - h * pr) > 1)
    renderer.setSize(w, h, false);
  lens.aspect = w / h;
  lens.updateProjectionMatrix();
  effects.mat.uniforms.scale.value = h * pr;
  return true;
}
function camera(delta) {
  if (phase === "garage" || phase === "boot") {
    const d = (4.25 * macroZoom) / Math.min(1, lens.aspect * 1.14),
      x = 42;
    const y = 0.23;
    lens.position.set(
      x + Math.sin(macroYaw) * Math.cos(macroTilt) * d,
      y + Math.sin(macroTilt) * d,
      Math.cos(macroYaw) * Math.cos(macroTilt) * d,
    );
    lens.up.set(0, 1, 0);
    lens.lookAt(x, y, 0);
    return lens;
  }
  if (phase === "replay") {
    const b = heat.outs.at(-1) || heat.bots[0],
      p = b.rig.position;
    lens.position.set(p.x + 2.55, p.y + 1.38, p.z + 2.91);
    lens.up.set(0, 1, 0);
    lens.lookAt(p.x, p.y + 0.13, p.z);
    return lens;
  }
  const focus = focusBot(),
    lastOut = heat.outs.at(-1);
  const out = heat.closed && lastOut?.exitPoint ? lastOut : focus;
  const shot =
    out.exitPoint && gameTime - out.exitVisualTime < 2.6 ? out : null;
  return driverCamera.update(
    liveCamera,
    focus,
    heat,
    owners,
    lens.aspect,
    delta,
    shot,
  );
}
function drawMarkers(cam) {
  const el = $("view"),
    w = el.clientWidth,
    h = el.clientHeight;
  heat.bots.forEach((b, i) => {
    const tag = $("markers").children[i];
    if (!tag) return;
    const v = b.rig.position
      .clone()
      .add(V(0, 0.7, 0))
      .project(cam);
    tag.hidden =
      Math.abs(v.x) > 0.98 ||
      Math.abs(v.y) > 0.94 ||
      v.z > 1 ||
      v.z < -1 ||
      !b.live ||
      phase === "replay" ||
      (b === focusBot() && ["chase", "hood"].includes(liveCamera));
    tag.style.left = (v.x * 0.5 + 0.5) * w + "px";
    tag.style.top = (-v.y * 0.5 + 0.5) * h - 13 + "px";
    tag.style.rotate=liveCamera==="table"?seatLayout[i][2]+"deg":"";
    tag.textContent =
      b.stats.invertible&&heat.pose(b).u.y<-.5?"P"+(i+1)+" ⇅":b.flipped > 0 ? "↻ " + Math.ceil(3 - b.flipped) : "P" + (i + 1);
  });
}
function simulate() {
  if (phase === "grid") {
    readPads();
    return;
  }
  if (phase === "count") {
    readPads();
    if (phase !== "count") return;
    const sec = Math.ceil(goAt - gameTime);
    if (sec <= 0) {
      phase = "live";
      renderSeats();
      notice("Старт!", 0.7);
      sound.tone(720, 990, 0.26, 0.18);
    } else if (pending !== sec) {
      pending = sec;
      notice(String(sec), 1);
      sound.tone(350, 320, 0.1, 0.12);
    }
    return;
  }
  if (phase === "live") {
    const input = controls();
    if (phase !== "live") return;
    if(hitStop>0)hitStop--;else heat.step(input);
    for (const b of heat.bots) effects.traces(b);
    const tick = ++captureTick;
    if (tick !== lastSample) {
      lastSample = tick;
      poses.push(stateSnapshot());
      if (poses.length > 300) poses.shift();
    }
  } else if (phase === "settle" || phase === "result") {
    if (coast < 4.5 || phase === "settle") {
      heat.step(phase === "settle" ? controls() : [], true);
      coast += dt;
    }
    if (phase === "settle" && coast >= 2.0) {
      const b = focusBot(),
        v = b.body.linvel(),
        w = b.body.angvel();
      if (
        coast >= 4.5 ||
        (Math.hypot(v.x, v.y, v.z) < 0.65 && Math.hypot(w.x, w.y, w.z) < 1.1)
      )
        resultPanel();
    }
  } else if (phase === "replay") {
    review += dt * 0.67;
    if (review >= (poses.length - 1) / 60) {
      endReview();
      return;
    }
    const index = Math.min(poses.length - 1, Math.floor(review * 60)),
      frame = poses[index];
    setPose(
      frame,
      poses[Math.min(index + 1, poses.length - 1)],
      review * 60 - index,
    );
    while (
      reviewCursor < historyFX.length &&
      historyFX[reviewCursor].time <= frame.time
    ) {
      const e = historyFX[reviewCursor++];
      effects.event(e.kind, e.p, e.n, e.b, e.dir);
    }
  }
}
let qaFrozen = false;
let frameAverage = 1 / 60,
  lastResolutionChange = 0;
function adaptResolution(frameSeconds, now) {
  if (
    !heat ||
    !["live", "count", "settle"].includes(phase) ||
    location.hash === "#qa" ||
    frameSeconds <= 0 ||
    frameSeconds > 0.5
  )
    return;
  frameAverage += (frameSeconds - frameAverage) * 0.07;
  if (now - lastResolutionChange < 2300) return;
  const displayMax = Math.min(devicePixelRatio || 1, 1.5),
    current = renderer.getPixelRatio();
  const next =
    frameAverage > 0.033
      ? Math.max(Math.min(0.67, displayMax), current - 0.16)
      : frameAverage < 0.018
        ? Math.min(displayMax, current + 0.08)
        : current;
  if (Math.abs(next - current) > 0.01) {
    renderer.setPixelRatio(next);
    lastResolutionChange = now;
    frameAverage = 1 / 60;
  }
}
function frame(now, manual = false) {
  if (!manual) requestAnimationFrame(frame);
  if (qaFrozen && !manual) return;
  const measured = (now - (last || now)) / 1000;
  adaptResolution(measured, now);
  const delta = Math.min(measured, 0.13);
  last = now;
  if (!sizing()) return;
  if (phase === "pause" || phase === "linkwait") readPads();
  if (phase !== "pause" && phase !== "linkwait") {
    gameTime += delta;
    acc += delta;
    let n = 0;
    while (acc >= dt && n++ < 8) {
      simulate();
      acc -= dt;
    }
    if (heat && delta > 0 && ["live", "settle"].includes(phase))
      heat.renderPose(T.MathUtils.clamp(acc / dt, 0, 1));
    effects.step(phase === "replay" ? delta * 0.67 : delta);
  }
  if (phase === "garage" && !orbit && now - lastRotate > 3500)
    macroYaw += delta * 0.075;
  if (heat) {
    const radius = phase === "replay" ? heat.replayRadius : heat.r;
    arena.boundary.scale.set(radius / arena.r, radius / arena.r, 1);
    arena.runoff.scale.copy(arena.boundary.scale);
    arena.ringLine.update(heat, gameTime, phase === "replay");
    arena.ticks.forEach((o, j) => {
      o.scale.copy(arena.boundary.scale);
    });
    arena.sectors.forEach((s) => {
      const t = gameTime - s.userData.react;
      if(t<0||(!(t<1.2)&&!s.userData.moving))return;
      s.userData.moving=t<1.2;
      for(const row of s.children){
        const rest=row.userData.rest;if(!rest)continue;
        for(let i=0;i<row.count;i++){
          const lag=(i*17%13)*.014, age=t-lag;
          row.instanceMatrix.array[i*16+13]=rest[i]+(age>0&&age<1?Math.abs(Math.sin(age*(14+i%5)))*(1-age)*.13*s.userData.amp:0);
        }
        row.instanceMatrix.needsUpdate=true;
      }
    });
    if (gameTime > noticeTill && $("announce").textContent)
      $("announce").textContent = "";
    if (gameTime > nextUi) {
      hud();
      nextUi = gameTime + 0.12;
    }
  }
  const singleView =
    heat &&
    owners.filter((o) => o != null).length === 1 &&
    liveCamera !== "table" &&
    ["live", "count", "settle"].includes(phase);
  document.body.classList.toggle("singleView", !!singleView);
  $("places").hidden = !singleView;
  if (!singleView) document.body.classList.remove("showPlaces");
  const cam = camera(delta);
  lastCam = cam;
  if (heat && gameTime > nextMotor) {
    sound.drive(
      phase === "live" || phase === "settle" ? heat.bots : [],
      focusBot(),
      cam,
    );
    nextMotor = gameTime + 0.035;
  }
  cam.updateMatrixWorld();
  if (heat) {
    drawMarkers(cam);
    $("radar").hidden = liveCamera === "table" || phase === "replay";
    if (!$("radar").hidden && now - lastRadar > 65) {
      paintRadar($("radar"), heat, focusBot(), cam);
      lastRadar = now;
    }
    broadcast.draw(
      now,
      renderer,
      scene,
      heat,
      totals,
      round,
      phase,
      $("announce").textContent,
    );
  }
  // [ТЗ3 BUG-10] Смещение тряски только на время отрисовки кадра, затем позиция возвращается.
  stepShake(Math.min(0.05, delta || 0));
  const shook = shake.on && phase !== "replay" && (Math.abs(shake.x) + Math.abs(shake.y) > 1e-4);
  const saved = shook ? cam.position.clone() : null;
  if (shook) {
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    cam.position.x += e[0] * shake.x + e[4] * shake.y;
    cam.position.y += e[1] * shake.x + e[5] * shake.y;
    cam.position.z += e[2] * shake.x + e[6] * shake.y;
    cam.updateMatrixWorld();
  }
  if (postfx) postfx.render(scene, cam, now / 1000);
  else renderer.render(scene, cam);
  if(heat && ["count","live","settle"].includes(phase)){personal.draw(renderer,scene,heat,owners,seatLayout,now);
    if(phones.size&&now>=nextPhoneState){nextPhoneState=now+100;for(const i of phones.keys())relay.send({t:"st",s:i+1,...telemetry(heat.bots[i],heat)});}}
  if (saved) {
    cam.position.copy(saved);
    cam.updateMatrixWorld();
  }
}
async function boot() {
  catalog.forEach((r, j) => {
    const b = document.createElement("button");
    b.className = "card";
    b.innerHTML = "<small>" + String(j+1).padStart(2,"0") + '</small><img alt=""><b></b>';
    b.querySelector("img").src = r.image;
    b.querySelector("b").textContent = r.name;
    b.onclick = () => {
      select(j);
      lastRotate = performance.now();
    };
    $("roster").append(b);
  });
  select(0);
  try {
    renderer = new T.WebGLRenderer({
      canvas: $("view"),
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    if (wowWanted()) postfx = new PostFX(renderer); // [ТЗ3 REN-01] «вау-слой», см. postfx.js
    const env = buildScene(renderer);
    scene = env.scene;
    studio = env.garage;
    sun = env.sun;
    effects = new Effects(scene);
    configureSun(true);
    select(
      Math.max(0,catalog.findIndex(c=>c.name.toLowerCase().split(" ").includes(new URLSearchParams(location.search).get("model")))),
    );
    await init();
    $("loading").hidden = true;
    $("start").disabled = false;
    phase = "garage";
    requestAnimationFrame(frame);
  } catch (e) {
    $("loading").textContent =
      "Не удалось открыть 3D. Включите аппаратное ускорение в браузере и откройте файл снова.";
    console.error(e);
    return;
  }
  $("tableLayout").onchange=e=>{personal.mode=e.target.value;};
  $("pace").onchange = () => select(selected);
  $("start").onclick = enter;
  $("help").onclick = help;
  $("sound").onclick = () => {
    sound.start();
    sound.mute(!sound.muted);
    syncMuteButtons();
  };
  // [ТЗ3 BUG-09] Кнопка звука в бою.
  $("fightMute").onclick = () => {
    sound.start();
    sound.mute(!sound.muted);
    syncMuteButtons();
  };
  syncMuteButtons();
  $("cast").onclick = () => {
    if (!broadcast.open())
      notice("Разрешите отдельное окно для зрительского экрана");
  };
  window.addEventListener("pagehide", () => broadcast.close());
  $("pause").onclick = pauseGame;
  $("places").onclick = () => {
    const show = document.body.classList.toggle("showPlaces");
    $("places").setAttribute("aria-expanded", String(show));
  };
  $("cam").onclick = cameraChoice;
  for (const [id, label] of views) {
    const b = document.createElement("button");
    b.className = "minor";
    b.dataset.view = id;
    b.textContent = label;
    b.onclick = () => switchCamera(id);
    $("camMenu").append(b);
  }
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest(".cameraControls") && !$("camMenu").hidden) {
      $("camMenu").hidden = true;
      $("cam").setAttribute("aria-expanded", "false");
    }
  });

  $("full").onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else
      document.documentElement
        .requestFullscreen?.()
        .catch(() => notice("Полноэкранный режим недоступен"));
  };
  $("rhinoVersion").onclick = () => {
    classicRhino = !classicRhino;
    select(2);
    lastRotate = performance.now();
  };
  $("angle").onclick = () => {
    macroSlot = (macroSlot + 1) % 3;
    macroTilt = [0.85, 0.29, 1.45][macroSlot];
    macroYaw = [0.48, 1.03, 0.04][macroSlot];
    lastRotate = performance.now();
  };
  const canvas = $("view");
  canvas.onpointerdown = (e) => {
    if (phase !== "garage") return;
    orbit = { x: e.clientX, y: e.clientY, id: e.pointerId };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (!orbit || e.pointerId !== orbit.id) return;
    macroYaw -= (e.clientX - orbit.x) * 0.012;
    macroTilt = T.MathUtils.clamp(
      macroTilt + (e.clientY - orbit.y) * 0.009,
      0.12,
      1.52,
    );
    orbit.x = e.clientX;
    orbit.y = e.clientY;
    lastRotate = performance.now();
  };
  canvas.onlostpointercapture = () => (orbit = null);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (phase !== "garage") return;
      e.preventDefault();
      macroZoom = T.MathUtils.clamp(macroZoom + e.deltaY * 0.0007, 0.8, 1.5);
    },
    { passive: false },
  );
  window.addEventListener("keydown", (e) => {
    if (!e.repeat && ["live", "grid", "count"].includes(phase)) {
      const n = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
      if (n >= 0 || e.code === "KeyC") {
        switchCamera(
          views[
            n >= 0
              ? n
              : (views.findIndex((v) => v[0] === liveCamera) + 1) % views.length
          ][0],
        );
        return;
      }
    }
    if (e.code === "Escape" && !e.repeat) {
      if (!$("camMenu").hidden) {
        setView(liveCamera);
        return;
      }

      if (phase === "garage") hide();
      else if (phase === "replay") endReview();
      else pauseGame();
      return;
    }
    if (phase === "live" || phase === "count" || phase === "settle") {
      if (
        ["Space", "ArrowLeft", "ArrowUp", "ArrowDown", "ArrowRight"].includes(
          e.code,
        )
      )
        e.preventDefault();
      keys.add(e.code);
    }
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => {
    resetInput();
    if (!broadcast.win || broadcast.win.closed) {
      if (phase === "live" || phase === "count") pauseGame();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && (phase === "live" || phase === "count")) pauseGame();
  });
  if (location.hash === "#qa")
    window.tableTest = {
      get arena() {
        return arena;
      },
      get garageModel() {
        return model;
      },
      get heat() {
        return heat;
      },
      get phase() {
        return phase;
      },
      get owners() {
        return owners;
      },
      get renderer() {
        return renderer;
      },
      get fx() {
        return effects;
      },
      freezeFrame() {
        qaFrozen = true;
      },
      advanceFrames(n, ms = 1000 / 60) {
        if (!qaFrozen) throw Error("Freeze first");
        for (let i = 0; i < n; i++) frame(last + ms, true);
      },
      get camera() {
        return liveCamera === "table"
          ? driverCamera.overhead // [ТЗ3 TBL-02]
          : liveCamera === "top"
            ? driverCamera.ortho
            : driverCamera.cam;
      },
      snapshot: stateSnapshot,
    };
}
boot();
