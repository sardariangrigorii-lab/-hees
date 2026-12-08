import { buildShell, studioSpecs, studioRows, studioPhotos } from "./studio-machines.js";
import { dressRhino } from "./rhino.js";
import edgeURL from "./machined-edge.webp";
import { tireCrown, wheelRim, chassisDetail } from "./running-gear.js";
import detailURL from "./panel-normal.webp";
import ormURL from "./panel-orm.webp";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import assets from "./assets.json";

export const catalog = [
  [
    "Iron Jackal",
    "Шасси 6×6",
    "Секционный клин",
    "Упор",
    2.4,
    3.6,
    "#f29452",
    "Оранжевые секции клина принимают первый контакт. Упор помогает удержать соперника у линии.",
  ],
  [
    "Glass Viper",
    "Скоростное шасси",
    "Усиленный нос",
    "Уклон",
    1,
    6,
    "#6be1e6",
    "Открытая подвеска, узкий нос и лёгкий корпус. Заходи в бок и уходи от ответного удара.",
  ],
  [
    "Cinder Rhino",
    "Тяжёлый отвал",
    "Парное пламя",
    "Огненный выброс",
    2,
    3.4,
    "#e0ad72",
    "Бронзовый отвал удерживает противника в струе. Нагрев ограничивает мощность его привода.",
  ],
  [
    "Volt Mantis",
    "Шарнирный захват",
    "Смыкание лап",
    "Разряд",
    1.3,
    4.9,
    "#b3e368",
    "Сведи лапы вокруг соперника и тащи к черте. Разряд действует на захваченную машину.",
  ],
  [
    "Crimson Scarab",
    "Роторное шасси",
    "Удар ротора",
    "Тормоз ротора",
    1.7,
    4.1,
    "#ff5773",
    "Раскрути верхний диск перед контактом. После удара ему потребуется время для нового разгона.",
  ],
  [
    "Frost Bull",
    "Подъёмное шасси",
    "Подброс рогами",
    "Криовыброс",
    1.8,
    4.5,
    "#8dbafa",
    "Подведи рога под борт и подбрось машину. Иней перед носом снижает сцепление шин.",
  ],
  ...studioRows,
].map(([name, type, weapon, skill, mass, speed, color, desc], i) => ({
  name,
  type,
  weapon,
  skill,
  mass,
  speed: speed * 2.25,
  color,
  desc,
  image: assets[i]?.tex ?? studioPhotos[i-6],
  invertible: i === 7,
}));
const mat = (color, metalness = 0.5, roughness = 0.38) =>
  new T.MeshStandardMaterial({ color, metalness, roughness });
export const steel = mat(0x899397, 0.85, 0.27),
  rubber = mat(0x1d2020, 0.06, 0.82),
  tread = mat(0x292c2c, 0.05, 0.79),
  under = mat(0x272d2e, 0.67, 0.47),
  brass = mat(0xc39561, 0.82, 0.29);
const V = (x, y, z) => new T.Vector3(x, y, z);
function add(g, geo, m, x = 0, y = 0, z = 0) {
  const mesh = new T.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}
export function bar(g, a, b, r, m) {
  const d = b.clone().sub(a);
  const o = add(g, new T.CylinderGeometry(r, r, d.length(), 8), m);
  o.position.copy(a).lerp(b, 0.5);
  o.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return o;
}
const from64 = (s) => Uint8Array.from(atob(s), (x) => x.charCodeAt(0));
const cache = [];
const textureLoader = new T.TextureLoader();
const relief = textureLoader.load(detailURL),
  finish = textureLoader.load(ormURL);
const edgeMap = textureLoader.load(edgeURL);
edgeMap.wrapS = T.RepeatWrapping;
edgeMap.anisotropy = 8;
edgeMap.colorSpace = T.SRGBColorSpace;
const metalGrain = edgeMap.clone();
metalGrain.colorSpace = T.NoColorSpace;
metalGrain.wrapT = T.RepeatWrapping;
metalGrain.repeat.set(2, 2);
metalGrain.needsUpdate = true;
for (const m of [steel, under, brass]) {
  m.roughnessMap = metalGrain;
  m.roughness = 0.95;
  m.envMapIntensity = 0.68;
  m.bumpMap = metalGrain;
  m.bumpScale = 0.00085;
}

function patchMap(source, i) {
  const map = source.clone();
  map.repeat.set(1 / 3, 1 / 2);
  map.offset.set((i % 3) / 3, (1 - Math.floor(i / 3)) / 2);
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}

function hulls(i) {
  if (cache[i]) return cache[i];
  const a = assets[i],
    nx = a.nx,
    ny = a.ny,
    hh = from64(a.heights),
    tex = new T.TextureLoader().load(a.tex);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 8;
  const finishMap = patchMap(finish, i);
  const top = new T.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.78,
    roughness: 0.97,
    metalnessMap: finishMap,
    roughnessMap: finishMap,
    normalMap: patchMap(relief, i),
    normalScale: new T.Vector2(0.65, 0.65),
    clearcoat: i === 1 || i === 4 ? 0.31 : 0.12,
    clearcoatRoughness: 0.35,
    envMapIntensity: 1.04,
  });
  top.map = tex;
  top.side = T.DoubleSide;
  const side = new T.MeshStandardMaterial({
    color: 0xb8b5a9,
    map: edgeMap,
    metalness: 0.29,
    roughness: 0.72,
    envMapIntensity: 0.35,
    bumpMap: edgeMap,
    bumpScale: 0.0018,
  });
  side.side = T.DoubleSide;
  return (cache[i] = a.parts.map((p) => {
    const raw = from64(p.pts),
      v = new Uint16Array(raw.buffer),
      rawTri = from64(p.faces),
      tri = Array.from(new Uint16Array(rawTri.buffer)),
      uv = [],
      pos = [],
      walls = [],
      open = new Map();
    const thick = p.kind === "frame" ? 0.064 : 0.03;
    for (let n = 0; n < v.length; n += 3) {
      const u = v[n] / 65535,
        yy = v[n + 1] / 65535;
      pos.push(
        (u - 0.5) * a.width,
        (v[n + 2] / 65535) * 0.8,
        (yy - 0.5) * a.length,
      );
      uv.push(u, 1 - yy);
    }
    const N = pos.length / 3;
    for (let n = 0; n < N; n++) {
      pos.push(
        pos[n * 3],
        Math.max(0.034, pos[n * 3 + 1] - thick),
        pos[n * 3 + 2],
      );
      uv.push(uv[n * 2], uv[n * 2 + 1]);
    }
    for (let n = 0; n < tri.length; n += 3) {
      const face = tri.slice(n, n + 3);
      walls.push(face[0] + N, face[2] + N, face[1] + N);
      for (let j = 0; j < 3; j++) {
        const v1 = face[j],
          v2 = face[(j + 1) % 3],
          key = Math.min(v1, v2) * N + Math.max(v1, v2);
        if (open.has(key)) open.delete(key);
        else open.set(key, [v1, v2]);
      }
    }
    const bounds = new Map();
    for (const [k, l] of open.values()) {
      const dx = pos[3 * l] - pos[3 * k],
        dz = pos[3 * l + 2] - pos[3 * k + 2],
        len = Math.hypot(dx, dz) || 1;
      for (const ix of [k, l]) {
        const n = bounds.get(ix) || new T.Vector2();
        n.add(new T.Vector2(-dz / len, dx / len));
        bounds.set(ix, n);
      }
    }
    for (const n of bounds.values()) n.normalize();
    const starts = new Map(open.values()),
      distances = new Map();
    for (const from of starts.keys()) {
      let k = from,
        distance = 0;
      while (starts.has(k) && !distances.has(k)) {
        const l = starts.get(k);
        distances.set(k, distance);
        distance += Math.hypot(
          pos[3 * l] - pos[3 * k],
          pos[3 * l + 2] - pos[3 * k + 2],
        );
        k = l;
      }
    }

    for (const [k, l] of open.values()) {
      const start = pos.length / 3,
        bevel = Math.min(thick * 0.19, 0.0085);
      for (const [fraction, bulge] of [
        [0, 0],
        [0.12, 0.8],
        [0.23, 1],
        [0.8, 1],
        [1, 0.1],
      ]) {
        for (const idx of [k, l]) {
          const j = idx * 3,
            n = bounds.get(idx);
          pos.push(
            pos[j] + n.x * bulge * bevel,
            T.MathUtils.lerp(pos[j + 1], pos[(idx + N) * 3 + 1], fraction),
            pos[j + 2] + n.y * bulge * bevel,
          );
          const u =
            (distances.get(k) +
              (idx === l
                ? Math.hypot(
                    pos[3 * l] - pos[3 * k],
                    pos[3 * l + 2] - pos[3 * k + 2],
                  )
                : 0)) /
            0.63;
          uv.push(u, 1 - fraction);
        }
      }
      for (let rung = 0; rung < 4; rung++) {
        const j = start + 2 * rung;
        walls.push(j, j + 2, j + 3, j, j + 3, j + 1);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    geo.setIndex(tri.concat(walls));
    geo.addGroup(0, tri.length, 0);
    geo.addGroup(tri.length, walls.length, 1);
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    const pivot = geo.boundingBox.getCenter(new T.Vector3());
    geo.translate(-pivot.x, -pivot.y, -pivot.z);
    return { geo, mats: [top, side], pivot, kind: p.kind };
  }));
}
function inst(g, geo, material, transforms) {
  const mesh = new T.InstancedMesh(geo, material, transforms.length);
  transforms.forEach((f, i) => {
    const a = new T.Object3D();
    f(a);
    a.updateMatrix();
    mesh.setMatrixAt(i, a.matrix);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}
const wallMats = [];
function sidewallMat(i) {
  if (wallMats[i]) return wallMats[i];
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.translate(128, 128);
  ctx.fillStyle = "#242626";
  ctx.beginPath();
  ctx.arc(0, 0, 127, 0, Math.PI * 2);
  ctx.arc(0, 0, 82, 0, Math.PI * 2, true);
  ctx.fill();
  for (let n = 0; n < 8; n++) {
    ctx.beginPath();
    ctx.arc(0, 0, 83 + n * 5.9, 0, Math.PI * 2);
    ctx.strokeStyle = n % 2 ? "#303232" : "#171a1a";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  for (let j = 0; j < 2; j++) {
    const text = j
      ? "SPORT  •  " + String(160 + i * 12)
      : "T S   /   R A D I A L";
    for (let k = 0; k < text.length; k++) {
      ctx.save();
      ctx.rotate((k - (text.length - 1) / 2) * 0.103 + j * Math.PI);
      ctx.fillStyle = "#797b71";
      ctx.font = "bold 11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(text[k], 0, -102);
      ctx.restore();
    }
  }
  // Rubber inspection mark set into one shoulder gives the eye a phase reference at low speed.
  ctx.rotate(0.77);
  // A single asymmetric inspection stripe reads at speed from either side of the table.
  ctx.fillStyle = "#c8b994";
  ctx.fillRect(-6, -123, 10, 23);
  ctx.fillStyle = "#926d42";
  ctx.fillRect(7, -119, 3, 14);
  ctx.fillStyle = "#a08e61";
  ctx.beginPath();
  ctx.arc(103, 0, 2.4, 0, Math.PI * 2);
  ctx.fill();
  const tx = new T.CanvasTexture(c);
  tx.colorSpace = T.SRGBColorSpace;
  return (wallMats[i] = new T.MeshStandardMaterial({
    map: tx,
    alphaTest: 0.3,
    metalness: 0.03,
    roughness: 0.82,
  }));
}
const specs = [...assets, ...studioSpecs];
const prototypes = [];
function makeModel(i, classic) {
  const g = new T.Group(),
    parts = [],
    wheels = [],
    tools = [],
    accent = mat(catalog[i].color, 0.55, 0.3),
    a = specs[i];
  const bit = (o, kind) => {
    o.userData.kind = kind;
    parts.push(o);
    return o;
  };
  if (i >= 6) {
    const shell = buildShell(i, g, add);
    parts.push(...shell.parts); tools.push(...shell.tools);
  } else {
  chassisDetail(g, i, a, { steel, under, brass }, add, bar);
  const panels = [];
  for (const p of hulls(i)) {
    const m = add(g, p.geo, p.mats);
    panels.push(m);
    m.userData.shellKind = p.kind;
    m.position.copy(p.pivot);
    m.userData.home = m.position.clone();
    if (p.kind !== "frame") {
      bit(m, p.kind);
      if (p.kind === "tool" || p.kind === "rotor") tools.push(m);
    }
  }
  // [ТЗ3 BUG-01] Кронштейн ставится на раму: луч вниз от низа детали до корпуса-рамы.
  // Раньше он ставился на y = max(0.038, y − 0.15) и у Viper, Mantis, Scarab висел в пустоте.
  // Если под деталью нет рамы, кронштейн не нужен и не создаётся.
  g.updateMatrixWorld(true);
  const frames = panels.filter((m) => m.userData.shellKind === "frame");
  const ray = new T.Raycaster();
  for (const m of panels) {
    if (m.userData.shellKind === "frame" || !frames.length) continue;
    m.geometry.computeBoundingBox();
    const box = m.geometry.boundingBox;
    const bottom = m.position.y + box.min.y;
    ray.set(V(m.position.x, bottom - 0.002, m.position.z), V(0, -1, 0));
    ray.far = 0.45;
    const hit = ray.intersectObjects(frames, false)[0];
    if (!hit) continue;
    const gap = bottom - hit.point.y;
    if (gap < 0.006) continue; // деталь лежит прямо на раме — кронштейн не виден и не нужен
    const height = Math.min(gap, 0.3);
    const mount = add(
      g,
      new T.CylinderGeometry(0.03, 0.045, height, 12),
      steel,
      hit.point.x,
      hit.point.y + height / 2,
      hit.point.z,
    );
    mount.castShadow = false;
    mount.userData.mountFor = m.userData.kind;
  }
  // Equipment mounted behind the removable shell remains visible after a side hit.
  for (const plate of parts.filter((p) => p.userData.kind === "armor")) {
    const pos = plate.position,
      sz = plate.geometry.boundingBox.getSize(V()),
      height = Math.max(0.083, pos.y - 0.11);
    const sx = Math.min(0.19, sz.x * 0.62),
      szp = Math.min(0.24, sz.z * 0.6);
    add(
      g,
      new RoundedBoxGeometry(sx, 0.039, szp, 1, 0.009),
      under,
      pos.x,
      height,
      pos.z,
    );
    for (let n = 0; n < 6; n++)
      add(
        g,
        new T.BoxGeometry(sx * 0.86, 0.011, 0.01),
        steel,
        pos.x,
        height + 0.024,
        pos.z + (szp * (n - 2.5)) / 7,
      );
    for (const sgn of [-1, 1])
      bar(
        g,
        V(pos.x + sx * 0.37, height - 0.01, pos.z + sgn * 0.02),
        V(pos.x * 0.7, height - 0.045, pos.z + sgn * 0.06),
        0.008,
        brass,
      );
  }
  g.updateMatrixWorld(true);
  function mount(x, z) {
    const hit = new T.Raycaster(V(x, 2, z), V(0, -1, 0)).intersectObjects(
      panels,
      false,
    )[0];
    if (!hit) return null;
    const loc = hit.object.worldToLocal(hit.point.clone());
    const root = new T.Group();
    root.position.copy(loc);
    hit.object.add(root);
    return root;
  }
  function stud(root, x, y, z, sz = 0.015) {
    add(
      root,
      new T.CylinderGeometry(sz * 1.22, sz * 1.22, 0.006, 16),
      steel,
      x,
      y,
      z,
    );
    add(root, new T.CylinderGeometry(sz, sz, 0.012, 6), brass, x, y + 0.007, z);
    add(
      root,
      new T.CylinderGeometry(sz * 0.37, sz * 0.37, 0.0015, 6),
      under,
      x,
      y + 0.014,
      z,
    );
  }
  for (const sgn of [-1, 1])
    for (const z of [-0.32, -0.02, 0.26]) {
      const place = mount(sgn * a.width * 0.165, z);
      if (place) {
        stud(place, 0, 0.002, 0, 0.012);
        place.userData.trim = "fastener";
      }
    }
  if (i === 0 || i === 2) {
    const deck = mount(0, -0.22);
    if (deck) {
      deck.userData.trim = "grille";
      const wide = i === 2 ? 0.285 : 0.17;
      add(
        deck,
        new RoundedBoxGeometry(wide, 0.025, 0.225, 2, 0.009),
        under,
        0,
        0.01,
        0,
      );
      for (let k = 0; k < 8; k++) {
        const slat = add(
          deck,
          new RoundedBoxGeometry(wide * 0.91, 0.011, 0.019, 1, 0.004),
          steel,
          0,
          0.025,
          (k - 3.5) * 0.026,
        );
        slat.rotation.x = -0.26;
      }
      for (const side of [-1, 1])
        for (const z of [-0.097, 0.097])
          stud(deck, side * wide * 0.45, 0.023, z, 0.009);
    }
  } else if (i === 1) {
    const top = mount(0, -0.12);
    if (top) {
      const glass = new T.MeshPhysicalMaterial({
        color: 0xa2dbe3,
        transmission: 1, ior: 1.58, thickness: 0.045,
        metalness: 0.3,
        roughness: 0.17,
        clearcoat: 1,
        clearcoatRoughness: 0.09,
      });
      add(top, new RoundedBoxGeometry(.077,.023,.20,2,.009), under,0,.006,0);
      add(top,new T.SphereGeometry(.017,12,8),new T.MeshStandardMaterial({color:0xaffcff,emissive:0x44e5f4,emissiveIntensity:2}),0,.014,.055);
      const lens = add(
        top,
        new T.SphereGeometry(1, 32, 14),
        glass,
        0,
        -0.054,
        0,
      );
      lens.scale.set(0.067, 0.08, 0.158);
    }
  } else if (i === 4) {
    const rotor = parts.find((p) => p.userData.kind === "rotor");
    if (rotor) {
      const y = rotor.geometry.boundingBox.max.y;
      const hub = add(
        rotor,
        new T.CylinderGeometry(0.112, 0.127, 0.039, 36),
        steel,
        0,
        y + 0.004,
        0,
      );
      for (let j = 0; j < 6; j++) {
        let th = (j * Math.PI) / 3;
        stud(
          rotor,
          0.083 * Math.sin(th),
          hub.position.y + 0.02,
          0.083 * Math.cos(th),
          0.012,
        );
      }
      add(
        rotor,
        new T.CylinderGeometry(0.033, 0.035, 0.018, 12),
        under,
        0,
        y + 0.037,
        0,
      );
    }
  } else {
    for (const side of [-1, 1]) {
      const joint = mount(side * 0.25, 0.27);
      if (!joint) continue;
      add(
        joint,
        new T.CylinderGeometry(0.05, 0.057, 0.02, 24),
        steel,
        0,
        0.008,
        0,
      );
      stud(joint, 0, 0.022, 0, 0.028);
      bar(joint, V(0, 0.011, 0), V(side * 0.035, 0.02, -0.11), 0.014, brass);
      bar(
        joint,
        V(side * 0.035, 0.02, -0.11),
        V(side * 0.043, 0.014, -0.16),
        0.009,
        steel,
      );
    }
  }
  }
  for (const [x, z, r, w] of a.wheels) {
    const s = Math.sign(x),
      wheel = new T.Group();
    wheel.position.set(x, r, z);
    g.add(wheel);
    bit(wheel, "wheel");
    wheels.push(wheel);
    wheel.userData.radius = r;
    wheel.userData.width = w;
    const profile = [
      [0, -0.43],
      [0.69, -0.47],
      [0.85, -0.5],
      [0.902, -0.41],
      [0.915, -0.28],
      [0.915, 0.28],
      [0.902, 0.41],
      [0.85, 0.5],
      [0.64, 0.49],
      [0.6, 0.32],
      [0, 0.32],
    ];
    const tire = add(
      wheel,
      new T.LatheGeometry(
        profile.map(([rr, yy]) => new T.Vector2(rr * r, yy * w)),
        36,
      ),
      rubber,
    );
    tire.rotation.z = Math.PI / 2;
    wheelRim(wheel, i, r, w, s, steel, under, brass, add);
    const rad = r * 0.89,
      faceX = s * w * 0.49;
    const ring = (radius, tube, x, material) => {
      const rim = add(
        wheel,
        new T.TorusGeometry(radius, tube, 5, 40),
        material,
        x,
        0,
        0,
      );
      rim.rotation.y = Math.PI / 2;
    };
    ring(r * 0.85, r * 0.012, faceX, rubber);
    ring(r * 0.68, r * 0.017, faceX, under);
    ring(r * 0.55, r * 0.025, s * w * 0.5, steel);
    const label = add(
      wheel,
      new T.CircleGeometry(rad, 48),
      sidewallMat(i),
      s * w * 0.504,
    );
    label.rotation.y = (s * Math.PI) / 2;
    const hub = add(
      wheel,
      new T.CylinderGeometry(r * 0.29, r * 0.32, w * 0.12, 12),
      under,
      s * w * 0.575,
    );
    hub.rotation.z = Math.PI / 2;
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3,
        bolt = add(
          wheel,
          new T.CylinderGeometry(r * 0.042, r * 0.045, w * 0.035, 6),
          brass,
          s * w * 0.65,
          Math.sin(a) * r * 0.22,
          Math.cos(a) * r * 0.22,
        );
      bolt.rotation.z = Math.PI / 2;
    }
    tireCrown(wheel, i, r, w);
    const witness = add(
      wheel,
      new T.CylinderGeometry(
        r * 1.004,
        r * 1.004,
        w * 0.35,
        12,
        1,
        true,
        0.5,
        0.083,
      ),
      new T.MeshStandardMaterial({
        color: 0xb4a27e,
        roughness: 0.89,
        metalness: 0,
      }),
    );
    witness.rotation.z = Math.PI / 2;
    witness.position.x = s * w * 0.18;
    const a1 = V(s * 0.16, r * 0.79, z - 0.13),
      a2 = V(x - s * w * 0.42, r, z);
    bar(g, a1, a2, 0.026, steel);
    bar(g, V(s * 0.16, r * 0.79, z + 0.13), a2, 0.022, under);
    const upper = V(s * 0.18, r + 0.1, z - 0.15);
    bar(g, upper, a2, 0.021, steel);
    const axis = a2.clone().sub(upper),
      dir = axis.clone().normalize(),
      u = dir
        .clone()
        .cross(V(0, 1, 0))
        .normalize(),
      v = dir.clone().cross(u),
      points = [];
    for (let k = 0; k <= 68; k++) {
      const t = k / 68,
        th = t * Math.PI * 12;
      points.push(
        upper
          .clone()
          .addScaledVector(axis, t)
          .addScaledVector(u, 0.038 * Math.cos(th))
          .addScaledVector(v, 0.038 * Math.sin(th)),
      );
    }
    add(
      g,
      new T.TubeGeometry(new T.CatmullRomCurve3(points), 68, 0.008, 4, false),
      accent,
    );
  }
  const panels = g.children.filter(p => p.userData.shellKind);
  if (i === 2 && !classic) dressRhino(panels, wheels);
  if (i < 6 && i !== 2) {
    // Use the armour that actually owns the marking, including after detachment.
    const inset = new T.MeshPhysicalMaterial({
      color: catalog[i].color,
      clearcoat: 0.32,
      roughness: 0.43,
      metalness: 0.24,
    });
    for (const side of [-1, 1]) {
      for (const z of [-0.28, 0.17]) {
        const x = side * a.width * 0.12;
        const hit = new T.Raycaster(V(x, 2, z), V(0, -1, 0)).intersectObjects(
          panels,
          false,
        )[0];
        if (!hit) continue;
        const m = add(
          hit.object,
          new RoundedBoxGeometry(0.031, 0.006, 0.12, 2, 0.003),
          inset,
        );
        m.userData.trim = "strip";
        m.position
          .copy(hit.object.worldToLocal(hit.point.clone()))
          .addScaledVector(hit.face.normal, 0.004);
        m.quaternion.setFromUnitVectors(V(0, 1, 0), hit.face.normal);
      }
    }
    for (const panel of panels) {
      const rim = panel.material[1];
      if (!rim.userData.edgeRim) {
        rim.userData.edgeRim = true;
        rim.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            "outgoingLight += vec3(.085,.096,.10)*pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);\n#include <opaque_fragment>",
          );
        };
      }
    }
  }
  return { g, parts, wheels, tools };
}

function consolidate(g, exclude) {
  const groups = new Map();
  for (const child of [...g.children]) {
    if (
      !child.isMesh ||
      child.isInstancedMesh ||
      exclude.has(child) ||
      Array.isArray(child.material)
    )
      continue;
    child.updateMatrix();
    const material = child.material;
    if (!groups.has(material)) groups.set(material, []);
    groups.get(material).push(child);
  }
  for (const [material, children] of groups) {
    if (children.length < 2) continue;
    const temp = children.map((c) => {
      const geo = c.geometry.index
        ? c.geometry.toNonIndexed()
        : c.geometry.clone();
      geo.applyMatrix4(c.matrix);
      return geo;
    });
    const merged = mergeGeometries(temp);
    if (merged) {
      const o = add(g, merged, material);
      for (const c of children) {
        g.remove(c);
        c.geometry.dispose();
      }
    }
    temp.forEach((v) => v.dispose());
  }
}
export function buildModel(i, classic = false) {
  const key = i === 2 && classic ? catalog.length : i;
  if (!prototypes[key]) {
    const m = makeModel(i, classic);
    for (const w of m.wheels) consolidate(w, new Set());
    consolidate(m.g, new Set(m.parts));
    prototypes[key] = m.g;
  }
  const g = prototypes[key].clone(true),
    parts = g.children.filter((o) => o.userData.kind),
    wheels = parts.filter((o) => o.userData.kind === "wheel"),
    tools = parts.filter((o) => ["tool", "rotor"].includes(o.userData.kind));
  return {
    g,
    parts,
    wheels,
    tools,
    width: specs[i].width,
    length: specs[i].length,
  };
}
let shadowTex;
export function contactShadow(width, length) {
  if (!shadowTex) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const ctx = c.getContext("2d"),
      g = ctx.createRadialGradient(64, 64, 5, 64, 64, 64);
    g.addColorStop(0, "rgba(8,10,9,.78)");
    g.addColorStop(0.56, "rgba(8,10,9,.63)");
    g.addColorStop(1, "rgba(8,10,9,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    shadowTex = new T.CanvasTexture(c);
  }
  const o = new T.Mesh(
    new T.PlaneGeometry(width, length),
    new T.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  o.rotation.x = -Math.PI / 2;
  o.position.y = 0.019;
  return o;
}
