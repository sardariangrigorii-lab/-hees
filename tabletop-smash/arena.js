import { RingLine } from "./ring-line.js";
import * as T from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import studioBytes from "./studio.hdr";
import roadColor from "./road-color.webp";
import roadNormal from "./road-normal.webp";
import roadArm from "./road-arm.webp";
import { steel, under, brass, contactShadow } from "./models.js";
const TAU = Math.PI * 2;
function solid(c, m = 0.4, r = 0.5) {
  return new T.MeshStandardMaterial({ color: c, metalness: m, roughness: r });
}
function mesh(g, geo, mat, x, y, z) {
  let m = new T.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}
function circle(g, r, h, y, mat) {
  return mesh(g, new T.CylinderGeometry(r, r, h, 128), mat, 0, y, 0);
}
function hoop(g, r, w, y, mat) {
  let o = mesh(g, new T.TorusGeometry(r, w, 8, 144), mat, 0, y, 0);
  o.rotation.x = Math.PI / 2;
  return o;
}
let seed = 198634;
function rnd() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}
const roads = [roadColor, roadNormal, roadArm].map((src, i) => {
  const tex = new T.TextureLoader().load(src);
  if (i === 0) tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
});
function marked(g, inR, outR, mat, y = 0.016) {
  const o = mesh(g, new T.RingGeometry(inR, outR, 160), mat, 0, y, 0);
  o.rotation.x = -Math.PI / 2;
  o.castShadow = false;
  return o;
}
function surface(g, r) {
  const textures = roads.map((t) => {
    const tex = t.clone();
    tex.repeat.setScalar(r * 0.68);
    tex.needsUpdate = true;
    return tex;
  });
  let o = circle(
    g,
    r,
    0.15,
    -0.075,
    new T.MeshStandardMaterial({
      map: textures[0],
      color: 0x858e91,
      normalMap: textures[1],
      normalScale: new T.Vector2(0.62, 0.62),
      roughnessMap: textures[2],
      roughness: 1,
    }),
  );
  o.castShadow = false;
}
function batch(g, geo, m, fn, n) {
  const o = new T.InstancedMesh(geo, m, n);
  for (let i = 0; i < n; i++) {
    let p = new T.Object3D();
    fn(p, i, o);
    p.updateMatrix();
    o.setMatrixAt(i, p.matrix);
  }
  o.receiveShadow = true;
  g.add(o);
  return o;
}
export function buildScene(renderer) {
  const scene = new T.Scene();
  scene.background = new T.Color("#101519");
  scene.fog = new T.FogExp2(0x101519, 0.016);
  const hdr = new RGBELoader().parse(
    studioBytes.buffer.slice(
      studioBytes.byteOffset,
      studioBytes.byteOffset + studioBytes.byteLength,
    ),
  );
  const env = new T.DataTexture(
    hdr.data,
    hdr.width,
    hdr.height,
    T.RGBAFormat,
    hdr.type,
  );
  env.colorSpace = T.LinearSRGBColorSpace;
  env.mapping = T.EquirectangularReflectionMapping;
  env.flipY = true;
  env.needsUpdate = true;
  const gen = new T.PMREMGenerator(renderer);
  scene.environment = gen.fromEquirectangular(env).texture;
  gen.dispose();
  env.dispose();
  const sun = new T.DirectionalLight(0xffe6ce, 1.9);
  sun.position.set(-5, 12, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {
    left: -14,
    right: 14,
    top: 14,
    bottom: -14,
    near: 0.1,
    far: 50,
  });
  sun.shadow.normalBias = 0.012;
  sun.shadow.bias = -0.0002;
  scene.add(sun, sun.target);
  const soft = new T.HemisphereLight(0xd8e5ee, 0x35312d, 0.47);
  scene.add(soft);
  let rim = new T.DirectionalLight(0xb6d6ef, 0.9);
  rim.position.set(6, 5, -7);
  scene.add(rim);
  const floor = mesh(
    scene,
    new T.PlaneGeometry(200, 200),
    solid(0x111618, 0.1, 0.79),
    0,
    -1.05,
    0,
  );
  floor.rotation.x = -Math.PI / 2;
  const garage = new T.Group();
  scene.add(garage);
  garage.position.x = 42;
  surface(garage, 2.1);
  garage.add(contactShadow(2.6, 3.55));
  circle(garage, 2.13, 0.14, -0.16, under);
  hoop(garage, 2.075, 0.012, -0.012, brass);
  marked(garage, 1.8, 1.809, solid(0x767d73));
  batch(
    garage,
    new T.BoxGeometry(0.012, 0.009, 0.052),
    brass,
    (p, i) => {
      const a = (i * TAU) / 100;
      p.position.set(1.86 * Math.sin(a), 0.008, 1.86 * Math.cos(a));
      p.rotation.y = a;
    },
    100,
  );
  return { scene, garage, sun };
}
function floorPaint(g, r) {
  const n = 1536,
    c = document.createElement("canvas");
  c.width = c.height = n;
  const q = c.getContext("2d");
  const u = n / (2 * (r + 4.4));
  q.translate(n / 2, n / 2);
  q.scale(u, u);
  function ring(rad, color, width, dash = []) {
    q.strokeStyle = color;
    q.lineWidth = width;
    q.setLineDash(dash);
    q.beginPath();
    q.arc(0, 0, rad, 0, Math.PI * 2);
    q.stroke();
    q.setLineDash([]);
  }
  ring(r + 2.72, "rgba(189,177,142,.40)", 0.018, [0.48, 0.1]);
  ring(r + 0.32, "rgba(177,176,154,.35)", 0.014);
  ring(r + 3.45, "rgba(34,36,33,.7)", 0.35);
  for (let i = 0; i < 120; i++) {
    q.save();
    q.rotate((i * Math.PI) / 60);
    q.fillStyle = i % 5 ? "rgba(181,176,155,.32)" : "rgba(217,200,147,.68)";
    q.fillRect(-0.012, r + 0.39, 0.024, i % 5 ? 0.08 : 0.18);
    q.restore();
  }
  const seats =
    r === 6
      ? [0, 180]
      : r === 7.5
        ? [-38, 38, 142, -142]
        : [-30, 30, 90, 150, -150, -90];
  seats.forEach((angle, i) => {
    q.save();
    q.rotate((-angle * Math.PI) / 180);
    q.translate(0, r * 0.62);
    q.lineWidth = 0.024;
    q.strokeStyle = "rgba(195,196,169,.48)";
    for (const side of [-1, 1])
      for (const end of [-1, 1]) {
        q.beginPath();
        q.moveTo(side * 0.93, end * 0.69);
        q.lineTo(side * 0.93, end * 1.1);
        q.lineTo(side * 0.51, end * 1.1);
        q.stroke();
      }
    q.font = "bold .28px sans-serif";
    q.textAlign = "center";
    q.fillStyle = "rgba(202,204,180,.55)";
    q.fillText("P 0" + (i + 1), 0, 1.51);
    q.restore();
  });
  for (let i = 0; i < 6; i++) {
    q.save();
    q.rotate((i * Math.PI) / 3);
    q.translate(0, r + 1.35);
    q.textAlign = "center";
    q.fillStyle = "rgba(200,191,158,.68)";
    q.font = "bold .37px sans-serif";
    q.fillText("SECTOR   /   0" + (i + 1), 0, 0);
    q.fillStyle = "rgba(210,186,110,.48)";
    for (let j = -4; j <= 4; j++) {
      q.save();
      q.translate(j * 0.21, 0.28);
      q.rotate(-0.43);
      q.fillRect(-0.025, -0.09, 0.05, 0.18);
      q.restore();
    }
    q.restore();
  }
  // Worn ink is part of the track surface and follows the same perspective.
  q.save();
  q.rotate(-0.15);
  q.textAlign = "center";
  q.fillStyle = "rgba(188,190,166,.38)";
  q.font = "italic 900 .54px sans-serif";
  q.fillText("TABLETOP", 0, -0.01);
  q.font = "italic 900 .65px sans-serif";
  q.fillText("SMASH", 0, 0.55);
  q.restore();
  q.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 23000; i++) {
    q.fillStyle = "rgba(0,0,0,.4)";
    q.fillRect(
      ((rnd() - 0.5) * n) / u,
      ((rnd() - 0.5) * n) / u,
      0.012 + rnd() * 0.035,
      0.015,
    );
  }
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 6;
  const o = new T.Mesh(
    new T.PlaneGeometry(n / u, n / u),
    new T.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  o.rotation.x = -Math.PI / 2;
  o.position.y = 0.006;
  g.add(o);
}
// The low driving cameras see past the rail into the indoor hall.
let hallMap;
function drivingBackdrop(g, edge) {
  if (!hallMap) {
    const c = document.createElement("canvas");
    c.width = 3072;
    c.height = 384;
    const q = c.getContext("2d");
    const bg = q.createLinearGradient(0, 0, 0, 384);
    bg.addColorStop(0, "#11191e");
    bg.addColorStop(0.47, "#253138");
    bg.addColorStop(0.74, "#263032");
    bg.addColorStop(1, "#151b1c");
    q.fillStyle = bg;
    q.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 48; i++) {
      let x = i * 64;
      q.fillStyle = i % 2 ? "#1c272b" : "#202b2f";
      q.fillRect(x + 2, 71, 61, 132);
      for (let n = 0; n < 21; n++) {
        q.fillStyle = "#182327";
        q.fillRect(x + 6, 76 + n * 5.7, 51, 2);
      }
      q.fillStyle = "#3c4444";
      q.fillRect(x, 64, 2, 286);
    }
    for (let i = 0; i < 6; i++) {
      let x = i * 512 + 48;
      q.fillStyle = "#121a1d";
      q.fillRect(x, 219, 415, 58);
      q.fillStyle = "#58625a";
      q.fillRect(x + 5, 226, 4, 43);
      q.font = "italic 800 15px sans-serif";
      q.fillStyle = "#a5a799";
      q.fillText("TABLETOP  SMASH", x + 22, 257);
      q.font = "bold 14px monospace";
      q.fillStyle = "#beaa7b";
      q.fillText("0" + (i + 1), x + 362, 256);
    }
    hallMap = new T.CanvasTexture(c);
    hallMap.colorSpace = T.SRGBColorSpace;
    hallMap.anisotropy = 4;
    hallMap.wrapS = T.RepeatWrapping;
    hallMap.repeat.x = -1;
  }
  const r = edge + 6.6;
  const wall = new T.Mesh(
    new T.CylinderGeometry(r, r, 7.4, 96, 1, true),
    new T.MeshBasicMaterial({ map: hallMap, side: T.BackSide }),
  );
  wall.position.y = 2.55;
  g.add(wall);
  const frame = solid(0x2d383d, 0.62, 0.48),
    glass = new T.MeshBasicMaterial({ color: 0xffe6be });
  for (const y of [2.4, 5.25]) {
    const truss = hoop(g, r - 0.3, 0.06, y, frame);
    truss.castShadow = false;
  }
  batch(
    g,
    new T.BoxGeometry(0.09, 3.8, 0.12),
    frame,
    (o, i) => {
      const a = (i * TAU) / 30;
      o.position.set((r - 0.32) * Math.sin(a), 3.7, (r - 0.32) * Math.cos(a));
      o.rotation.y = a;
    },
    30,
  );
  batch(
    g,
    new T.BoxGeometry(1.7, 0.12, 0.19),
    frame,
    (o, i) => {
      const a = (i * TAU) / 24;
      o.position.set((r - 0.72) * Math.sin(a), 3.65, (r - 0.72) * Math.cos(a));
      o.rotation.y = a;
    },
    24,
  );
  batch(
    g,
    new T.BoxGeometry(1.54, 0.045, 0.02),
    glass,
    (o, i) => {
      const a = (i * TAU) / 24;
      o.position.set((r - 0.83) * Math.sin(a), 3.64, (r - 0.83) * Math.cos(a));
      o.rotation.y = a;
    },
    24,
  );
}
export function buildArena(scene, r) {
  const g = new T.Group();
  scene.add(g);
  let edge = r + 4.5;
  drivingBackdrop(g, edge);
  const wood = solid(0x583f30, 0.12, 0.43);
  circle(g, edge + 1.6, 0.38, -0.54, wood);
  circle(g, edge + 1.52, 0.23, -0.27, under);
  hoop(g, edge + 1.51, 0.035, -0.2, brass);
  surface(g, edge + 1.36);
  const ringLine = new RingLine(g, r);
  const runoff = marked(
    g,
    r,
    r + 4.49,
    new T.MeshBasicMaterial({
      color: 0x192326,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
    0.009,
  );
  let boundary = marked(
      g,
      r - 0.13,
      r,
      new T.MeshBasicMaterial({ color: 0xf0f0dc }),
    ),
    ticks = [];
  for (let i = 0; i < 6; i++) {
    let o = mesh(
      g,
      new T.RingGeometry(
        r + 0.055,
        r + 0.11,
        36,
        1,
        (i * TAU) / 6 + 0.05,
        TAU / 6 - 0.1,
      ),
      new T.MeshBasicMaterial({ color: 0x927951 }),
      0,
      0.015,
      0,
    );
    o.rotation.x = -Math.PI / 2;
    ticks.push(o);
  }
  floorPaint(g, r);
  marked(g, 1.0, 1.012, solid(0x64695e));
  hoop(g, edge, 0.035, 0.43, steel);
  hoop(g, edge, 0.022, 0.21, under);
  batch(
    g,
    new T.CylinderGeometry(0.035, 0.05, 0.48, 6),
    steel,
    (p, i) => {
      let a = (i * TAU) / 84;
      p.position.set(edge * Math.cos(a), 0.23, edge * Math.sin(a));
    },
    84,
  );
  // Wire mesh is one line batch, with alternating diagonal strands.
  const lines = [];
  for (let i = 0; i < 640; i++) {
    let a = (i * TAU) / 640,
      b = ((i + 2) * TAU) / 640;
    for (let rev = 0; rev < 2; rev++)
      lines.push(
        Math.cos(a) * edge,
        rev ? 0.4 : 0.03,
        Math.sin(a) * edge,
        Math.cos(b) * edge,
        rev ? 0.03 : 0.4,
        Math.sin(b) * edge,
      );
  }
  const grid = new T.BufferGeometry();
  grid.setAttribute("position", new T.Float32BufferAttribute(lines, 3));
  g.add(
    new T.LineSegments(
      grid,
      new T.LineBasicMaterial({
        color: 0x767f82,
        transparent: true,
        opacity: 0.48,
      }),
    ),
  );
  const sectors = [];
  for (let s = 0; s < 6; s++) {
    const stand = new T.Group(),
      a = (s * TAU) / 6 + 0.32;
    g.add(stand);
    stand.position.set(
      Math.sin(a) * (edge + 0.77),
      0,
      Math.cos(a) * (edge + 0.77),
    );
    stand.rotation.y = a;
    for (let row = 0; row < 2; row++)
      mesh(
        stand,
        new T.BoxGeometry(2.9, 0.18, 0.4),
        under,
        0,
        0.13 + row * 0.2,
        row * 0.38,
      );
    const crowd = new T.Group();
    stand.add(crowd);
    for (let j = 0; j < 24; j++) {
      let row = j % 2,
        x = (Math.floor(j / 2) - 5.5) * 0.24,
        y = 0.32 + row * 0.23,
        z = row * 0.38;
      let tint = [0xa88b71, 0x677e84, 0x965c44, 0x9a9d8b, 0x4c5d6e][j % 5];
      const body = mesh(
        crowd,
        new T.CapsuleGeometry(0.064, 0.12, 2, 6),
        solid(tint, 0.05, 0.8),
        x,
        y,
        z,
      );
      body.castShadow = false;
      const head = mesh(
        crowd,
        new T.SphereGeometry(0.059, 7, 5),
        solid(j % 2 ? 0xa8886d : 0xc2a890, 0.04, 0.8),
        x,
        y + 0.16,
        z,
      );
      head.castShadow = false;
    }
    // Merge identical stationary crowd geometry per sector to keep draw calls low.
    const individuals = [...crowd.children];
    crowd.clear();
    for (const type of ["CapsuleGeometry", "SphereGeometry"]) {
      const group = individuals.filter((o) => o.geometry.type === type);
      let inst = new T.InstancedMesh(
        group[0].geometry,
        new T.MeshStandardMaterial({ roughness: 0.85 }),
        group.length,
      );
      group.forEach((v, i) => {
        v.updateMatrix();
        (inst.userData.rest??=[]).push(v.position.y);
        inst.setMatrixAt(i, v.matrix);
        inst.setColorAt(i, v.material.color);
        v.material.dispose();
      });
      crowd.add(inst);
    }
    sectors.push(crowd);
  }
  return { g, boundary, runoff, ringLine, ticks, sectors, r, edge };
}
