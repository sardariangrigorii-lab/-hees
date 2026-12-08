import brassflank from "./art/brass-flank.webp";
import brassdeck from "./art/brass-deck.webp";
import graniteflank from "./art/granite-flank.webp";
import granitedeck from "./art/granite-deck.webp";
import ravenflank from "./art/raven-flank.webp";
import ravendeck from "./art/raven-deck.webp";
import atlasflank from "./art/atlas-flank.webp";
import atlasdeck from "./art/atlas-deck.webp";
import ashflank from "./art/ash-flank.webp";
import ashdeck from "./art/ash-deck.webp";
import slateflank from "./art/slate-flank.webp";
import slatedeck from "./art/slate-deck.webp";
import map0 from "./art/finish-00.webp";
import map1 from "./art/finish-01.webp";
import map2 from "./art/finish-02.webp";
import map3 from "./art/finish-03.webp";
import map4 from "./art/finish-04.webp";
import map5 from "./art/finish-05.webp";
import photo0 from "./art/brass-halberd.webp";
import photo1 from "./art/granite-drum.webp";
import photo2 from "./art/raven-axe.webp";
import photo3 from "./art/atlas-lift.webp";
import photo4 from "./art/ash-undertow.webp";
import photo5 from "./art/slate-vise.webp";
export const studioPhotos = [photo0, photo1, photo2, photo3, photo4, photo5];
// [ТЗ3 3.3, REN-02] Dimensions and pivots are in game coordinates. The same meshes feed Rapier.
import * as T from "three";
import { abrasionMetal } from "./worn-steel.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import enamelURL from "./rhino-enamel.webp";
import machiningURL from "./rhino-machining.webp";

export const studioRows = [
  [
    "Brass Halberd",
    "Вертикальный спиннер",
    "Вертикальный диск",
    "Форсаж диска",
    1.6,
    4.4,
    "#c49a53",
    "Набери обороты и подведи диск под борт. Форсаж усиливает удар и нагревает привод.",
  ],
  [
    "Granite Drum",
    "Двустороннее шасси",
    "Зубчатый барабан",
    "Прыжок",
    1.2,
    5.2,
    "#a3aeaf",
    "Барабан быстро набирает обороты. Выступающие колёса позволяют продолжать бой на крыше.",
  ],
  [
    "Raven Axe",
    "Ударное шасси",
    "Удар клювом",
    "Якорь",
    1.5,
    4.2,
    "#7188ab",
    "Подведи нос под борт цели и опусти клюв. В баллоне запас на двадцать ударов.",
  ],
  [
    "Atlas Lift",
    "Тяжёлый контролёр",
    "Подъём вил",
    "Прижим",
    2.1,
    3.8,
    "#a6a063",
    "Подведи вилы снизу. Удерживай оружие для подъёма, затем замкни захват.",
  ],
  [
    "Ash Undertow",
    "Низкий подрезатель",
    "Нижний ротор",
    "Реверс",
    1.9,
    3.6,
    "#a5a9ae",
    "Низкий брус проходит под юбкой и ловит колесо. При встрече с клином заходи сбоку.",
  ],
  [
    "Slate Vise",
    "Шасси с захватом",
    "Гидравлический клык",
    "Гидроудар",
    2.2,
    3.5,
    "#819190",
    "Подхвати противника вилами и зажми между клыком и основанием.",
  ],
];
const dimensions = [
  [0.98, 1.52, 0.185, 0.67, 0.4],
  [1.01, 1.33, 0.211, 0.68, 0.26],
  [0.81, 1.46, 0.177, 0.63, 0.4],
  [1.05, 1.48, 0.19, 0.72, 0.36],
  [1.14, 1.4, 0.146, 0.78, 0.26],
  [0.99, 1.49, 0.18, 0.68, 0.4],
];
export const studioSpecs = dimensions.map(
  ([width, length, r, hullWidth, height]) => ({
    width,
    length,
    hullWidth,
    height,
    wheels: [-1, 1].flatMap((s) =>
      [-0.39, 0.24].map((z) => [s * (width / 2 - 0.078), z, r, 0.15]),
    ),
  }),
);
const loader = new T.TextureLoader();
const enamel = loader.load(enamelURL),
  milling = loader.load(machiningURL);
for (const tex of [enamel, milling]) {
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
}
const coatMaps = [map0, map1, map2, map3, map4, map5].map((url) => {
  const tex = loader.load(url);
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
});
const panelScans = [
  [brassflank, brassdeck],
  [graniteflank, granitedeck],
  [ravenflank, ravendeck],
  [atlasflank, atlasdeck],
  [ashflank, ashdeck],
  [slateflank, slatedeck],
].map((pair) =>
  pair.map((url) => {
    const tex = loader.load(url);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 8;
    return new T.MeshStandardMaterial({
      map: tex,
      color: 0xe9e5db,
      roughness: 0.65,
      metalness: 0.32,
      envMapIntensity: 0.63,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }),
);
function veneer(g, add, points, material) {
  const pos = [],
    uv = [],
    indices = [];
  for (let row = 0; row <= 12; row++)
    for (let col = 0; col <= 18; col++) {
      const u = col / 18,
        v = row / 12,
        location = points[0]
          .clone()
          .lerp(points[1], u)
          .lerp(points[3].clone().lerp(points[2], u), v);
      pos.push(...location.toArray());
      uv.push(u, 1 - v);
      if (col < 18 && row < 12) {
        const i = row * 19 + col;
        indices.push(i, i + 19, i + 1, i + 1, i + 19, i + 20);
      }
    }
  const geo = new T.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const face = add(g, geo, material);
  face.castShadow = false;
  face.userData.pressable = true;
  return face;
}
const finish = (color, properties = {}) =>
  new T.MeshPhysicalMaterial({
    color,
    metalness: 0.77,
    roughness: 0.49,
    clearcoat: 0.43,
    clearcoatRoughness: 0.37,
    envMapIntensity: 0.76,
    roughnessMap: enamel,
    bumpMap: enamel,
    bumpScale: 0.0011,
    ...properties,
  });
const iron = abrasionMetal(0x9a9e9d),
  lip = abrasionMetal(0xd0cec5),
  graphite = abrasionMetal(0x42484b);
const brass = finish(0xaf8647),
  rubber = new T.MeshStandardMaterial({ color: 0x242628, roughness: 0.89 });
const V = (x, y, z) => new T.Vector3(x, y, z);
const box = (x, y, z, r = 0.008) => new RoundedBoxGeometry(x, y, z, 2, r);
function sideProfile(points, thickness) {
  const shape = new T.Shape(points.map(([z, y]) => new T.Vector2(z, y)));
  const geo = new T.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.005,
    bevelThickness: 0.004,
  });
  geo.translate(0, 0, -thickness / 2).rotateY(-Math.PI / 2);
  geo.computeBoundingBox();
  const p = geo.attributes.position,
    uv = geo.attributes.uv,
    normal = geo.attributes.normal,
    b = geo.boundingBox;
  for (let i = 0; i < p.count; i++) {
    const z = (p.getZ(i) - b.min.z) / (b.max.z - b.min.z),
      y = (p.getY(i) - b.min.y) / (b.max.y - b.min.y),
      x = (p.getX(i) - b.min.x) / (b.max.x - b.min.x);
    uv.setXY(i, z, Math.abs(normal.getX(i)) > 0.65 ? y : x);
  }
  return geo;
}
function deckGeo(w, h, l, taper, drop) {
  const geo = new T.BoxGeometry(w, h, l, 24, 5, 30),
    p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      front = Math.max(0, (z / l) * 2);
    const edge = Math.max(0, (Math.abs(x) / w - 0.36) / 0.14);
    p.setXYZ(
      i,
      x *
        (1 - taper * front * 0.72 - 0.065 * Math.pow(Math.abs((z / l) * 2), 5)),
      y -
        drop * front * Math.max(0, y / h + 0.5) -
        0.013 * edge * Math.max(0, y / h + 0.5),
      z,
    );
  }
  geo.computeVertexNormals();
  return geo;
}
const cylinderX = (r, len, segments = 40) =>
  new T.CylinderGeometry(r, r, len, segments).rotateZ(Math.PI / 2);
const vectorBar = (a, b, r) => {
  const axis = b.clone().sub(a);
  return new T.CylinderGeometry(r, r, axis.length(), 16)
    .applyQuaternion(
      new T.Quaternion().setFromUnitVectors(V(0, 1, 0), axis.normalize()),
    )
    .translate(...a.clone().lerp(b, 0.5).toArray());
};
export function buildShell(i, group, add) {
  const n = i - 6,
    spec = studioSpecs[n],
    w = spec.hullWidth,
    h = spec.height;
  const paint = finish(0xf4f2ee, {
      map: coatMaps[n],
      metalness: n === 0 ? 0.85 : 0.62,
      iridescence: n === 2 ? 0.27 : 0,
      iridescenceIOR: 1.28,
    }),
    parts = [],
    tools = [];
  const piece = (name, kind, geo, mat, x, y, z, act) => {
    geo.computeBoundingBox();
    const m = add(group, geo, mat, x, y, z);
    m.name = name;
    m.userData.shellKind = kind;
    if (kind !== "frame") {
      m.userData.kind = kind;
      parts.push(m);
    }
    if (act) {
      m.userData.act = act;
      tools.push(m);
    }
    return m;
  };
  const bolt = (parent, x, y, z, r = 0.015) => {
    const b = add(parent, new T.CylinderGeometry(r, r, 0.012, 6), lip, x, y, z);
    b.userData.trim = "fastener";
    add(
      b,
      new T.CylinderGeometry(r * 0.43, r * 0.43, 0.002, 6),
      graphite,
      0,
      0.006,
      0,
    );
  };
  const frame = piece(
    "Монокок",
    "frame",
    deckGeo(w, 0.14, 1.0, 0.13, 0.025),
    graphite,
    0,
    0.17,
    -0.09,
  );
  for (const s of [-1, 1]) {
    add(frame, box(0.025, 0.025, 0.78), iron, s * w * 0.39, -0.076, 0);
    for (const z of [-0.4, -0.2, 0.03, 0.29])
      bolt(frame, s * w * 0.3, -0.077, z);
    const rail = piece(
      "Бортовая кассета " + s,
      "armor",
      deckGeo(0.136, h * 0.44, 0.95, n === 4 ? 0.65 : 0.16, 0.04),
      paint,
      s * (w * 0.5 + 0.028),
      h * 0.67,
      -0.1,
    );
    for (const z of [-0.38, -0.16, 0.14, 0.35])
      bolt(rail, 0, h * 0.22, z, 0.012);
    add(rail, box(0.016, 0.02, 0.57), lip, s * 0.067, -0.028, -0.02);
  }
  const cover = piece(
    "Сервисный люк",
    "armor",
    deckGeo(w * 0.96, 0.085, 0.86, n === 4 ? 0.61 : 0.18, 0.035),
    paint,
    0,
    h - 0.05,
    -0.13,
  );
  for (const s of [-1, 1])
    for (const z of [-0.34, 0.26]) bolt(cover, s * w * 0.33, 0.045, z);
  for (let row = 0; row < 8; row++)
    add(
      cover,
      box(w * 0.31, 0.012, 0.014, 0.003),
      graphite,
      -w * 0.16,
      0.046,
      -0.25 + row * 0.028,
    );
  // Raised service badge with stamped unit number, panel markings remain on a detached cover.
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#262c2b";
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = "#9f9e92";
  ctx.strokeRect(4, 4, 248, 120);
  ctx.fillStyle = "#ddd8bd";
  ctx.font = "bold 80px monospace";
  ctx.fillText(String(i + 1).padStart(2, "0"), 12, 86);
  ctx.font = "17px monospace";
  ctx.fillText("TS / WORKS", 121, 51);
  ctx.fillText("SERIES III", 121, 77);
  const tx = new T.CanvasTexture(c);
  tx.colorSpace = T.SRGBColorSpace;
  add(
    cover,
    new T.PlaneGeometry(0.17, 0.085).rotateX(-Math.PI / 2),
    new T.MeshStandardMaterial({ map: tx, roughness: 0.55, metalness: 0.32 }),
    w * 0.21,
    0.046,
    -0.23,
  );
  // Bent fenders have open wheel arches and separate outer faces. Scratches and fasteners
  // follow the curved sheet when a panel leaves the chassis.
  const rivetSide = (host, side, x, y, z) => {
    add(host, cylinderX(0.017, 0.009, 14), iron, x, y, z);
    const head = add(
      host,
      cylinderX(0.011, 0.013, 6),
      brass,
      x + side * 0.005,
      y,
      z,
    );
    head.userData.trim = "fastener";
  };
  if (n !== 1) {
    const r = spec.wheels[0][2],
      fenderHeight = n === 4 ? r * 2 + 0.016 : r * 2 + 0.041;
    const inset = spec.width * 0.5 - 0.076;
    for (const side of [-1, 1]) {
      const cheek = [
        [-0.62, -0.09],
        [-0.59, 0.055],
        [-0.42, 0.09],
        [-0.23, 0.055],
        [-0.12, 0.032],
        [0.03, 0.04],
        [0.18, 0.081],
        [0.36, 0.06],
        [0.48, -0.1],
        [0.44, -0.145],
        [0.38, -0.068],
        [0.32, 0.006],
        [0.19, 0.027],
        [0.09, -0.035],
        [0.02, -0.128],
        [-0.14, -0.143],
        [-0.21, -0.055],
        [-0.29, 0.001],
        [-0.45, 0.026],
        [-0.53, -0.043],
      ];
      const skirt = piece(
        "Наружное крыло " + side,
        "armor",
        sideProfile(cheek, 0.026),
        paint,
        side * (inset + 0.085),
        fenderHeight - 0.074,
        0,
      );
      for (const [z, y] of [
        [-0.55, 0.031],
        [-0.4, 0.06],
        [-0.2, 0.025],
        [-0.07, -0.086],
        [0.17, 0.053],
        [0.34, 0.035],
      ])
        rivetSide(skirt, side, side * 0.018, y, z);
      for (const axle of [-0.39, 0.24]) {
        const arch = piece(
          "Арка колеса " + side + "/" + axle,
          "armor",
          sideProfile(
            [
              [-0.2, -0.022],
              [-0.13, 0.061],
              [0.11, 0.064],
              [0.2, -0.022],
              [0.19, -0.035],
              [0.1, 0.046],
              [-0.12, 0.042],
              [-0.19, -0.038],
            ],
            0.175,
          ),
          paint,
          side * inset,
          fenderHeight - 0.04,
          axle,
        );
        add(arch, box(0.136, 0.008, 0.088), graphite, 0, 0.068, -0.035);
      }
    }
  }
  if (n === 0) {
    // Sloping pieces join each bearing to the shoulder. The inner race and belt remain on the frame.
    for (const s of [-1, 1]) {
      const prow = piece(
        "Латунная щека клина " + s,
        "armor",
        sideProfile(
          [
            [-0.23, -0.115],
            [-0.22, 0.13],
            [-0.07, 0.15],
            [0.4, -0.113],
            [0.43, -0.141],
            [-0.17, -0.141],
          ],
          0.13,
        ),
        paint,
        s * 0.287,
        0.2,
        0.345,
      );
      const facing = add(
        prow,
        sideProfile(
          [
            [-0.173, -0.101],
            [-0.177, 0.098],
            [-0.07, 0.105],
            [0.307, -0.099],
          ],
          0.006,
        ),
        iron,
        s * 0.072,
        0,
        0,
      );
      add(
        facing,
        sideProfile(
          [
            [-0.147, -0.082],
            [-0.15, 0.074],
            [-0.075, 0.083],
            [0.242, -0.081],
          ],
          0.004,
        ),
        paint,
        s * 0.006,
        0,
        0,
      );
      for (const [z, y] of [
        [-0.14, 0.063],
        [-0.13, -0.066],
        [0.17, -0.065],
      ])
        rivetSide(prow, s, s * 0.083, y, z);
      const drive = add(
        frame,
        cylinderX(0.095, 0.064),
        iron,
        s * 0.16,
        0.109,
        0.42,
      );
      add(drive, cylinderX(0.059, 0.073), graphite, 0, 0, 0);
    }
    const cowling = piece(
      "Наклонный кожух редуктора",
      "armor",
      sideProfile(
        [
          [-0.19, -0.023],
          [-0.16, 0.06],
          [0.055, 0.084],
          [0.22, -0.019],
        ],
        0.36,
      ),
      paint,
      0,
      h + 0.016,
      -0.14,
    );
    for (const s of [-1, 1])
      for (const z of [-0.11, 0.015]) bolt(cowling, s * 0.149, 0.069, z, 0.011);
    for (let k = 0; k < 8; k++)
      add(
        cowling,
        box(0.176, 0.011, 0.014),
        graphite,
        0,
        0.085,
        -0.089 + 0.019 * k,
      );
    piece(
      "Задний упор",
      "armor",
      sideProfile(
        [
          [-0.19, -0.067],
          [-0.17, -0.029],
          [0.03, 0.042],
          [0.1, 0.023],
        ],
        0.095,
      ),
      iron,
      0,
      0.19,
      -0.64,
    );
  }
  if (n === 3 || n === 2 || n === 5) {
    const base = piece(
      "Кожух привода",
      "armor",
      sideProfile(
        [
          [-0.22, -0.024],
          [-0.155, 0.123],
          [0.049, 0.135],
          [0.204, -0.019],
        ],
        n === 2 ? 0.29 : 0.41,
      ),
      paint,
      0,
      h - 0.006,
      -0.28,
    );
    for (const s of [-1, 1])
      for (let k = 0; k < 5; k++)
        add(
          base,
          box(0.01, 0.056, 0.015),
          graphite,
          s * (n === 2 ? 0.146 : 0.206),
          0.047,
          -0.117 + 0.032 * k,
        );
  }
  if (n === 4) {
    for (const side of [-1, 1]) {
      const flank = piece(
        "Плечо обтекателя " + side,
        "armor",
        deckGeo(0.3, 0.058, 0.8, 0.69, 0.038),
        paint,
        side * 0.257,
        0.288,
        -0.09,
      );
      for (let k = 0; k < 5; k++)
        add(
          flank,
          box(0.079, 0.009, 0.014),
          graphite,
          0,
          0.033,
          -0.18 + k * 0.033,
        );
    }
  }
  // These sheets use rectified regions from the generated product photographs. Each belongs
  // to the panel that deforms and detaches. Wheels and weapons stay fully modelled in 3D.
  for (const sgn of [-1, 1]) {
    const side = piece(
      "Маркированная боковая панель " + sgn,
      "armor",
      box(0.038, 0.148, 0.255),
      paint,
      sgn * (spec.width / 2 + 0.011),
      h * 0.61,
      -0.065,
    );
    const sx = sgn * 0.021;
    const outline = [
      V(sx, 0.067, 0.116),
      V(sx, 0.067, -0.116),
      V(sx, -0.067, -0.116),
      V(sx, -0.067, 0.116),
    ];
    if (sgn < 0) outline.reverse();
    veneer(side, add, outline, panelScans[n][0]);
  }
  if (n === 0) {
    for (const prow of parts.filter((p) =>
      p.name.startsWith("Латунная щека"),
    )) {
      const sgn = Math.sign(prow.position.x),
        sx = sgn * 0.085;
      const shape = [
        V(sx, 0.093, -0.159),
        V(sx, 0.093, -0.071),
        V(sx, -0.091, 0.258),
        V(sx, -0.091, -0.154),
      ];
      if (sgn > 0) shape.reverse();
      veneer(prow, add, shape, panelScans[n][1]);
    }
  } else if (n !== 3) {
    veneer(
      cover,
      add,
      [
        V(-w * 0.33, 0.0455, -0.35),
        V(w * 0.33, 0.0455, -0.35),
        V(w * 0.33, 0.0455, -0.024),
        V(-w * 0.33, 0.0455, -0.024),
      ],
      panelScans[n][1],
    );
  }
  const rail = (s, z, y, thick = 0.055) =>
    piece(
      "Передняя стойка " + s,
      "armor",
      sideProfile(
        [
          [-0.24, -0.08],
          [0.26, -0.07],
          [0.23, 0.045],
          [0.07, 0.11],
          [-0.22, 0.04],
        ],
        thick,
      ),
      iron,
      s * z,
      y,
      0.38,
    );
  const actuate = (label, geometry, mat, x, y, z, act) =>
    piece(label, "tool", geometry, mat, x, y, z, act);
  if (n === 0 || n === 1) {
    const drum = n === 1,
      r = drum ? 0.14 : 0.267,
      len = drum ? 0.66 : 0.091,
      sep = drum ? 0.38 : 0.13,
      y = drum ? 0.21 : 0.307;
    for (const s of [-1, 1]) {
      const fork = rail(s, sep, y - 0.04);
      add(fork, cylinderX(0.085, 0.075), lip, 0, 0.04, 0.16);
      add(fork, cylinderX(0.048, 0.089, 8), graphite, 0, 0.04, 0.16);
    }
    let wheelGeo = cylinderX(r, len, 64);
    if (!drum) {
      wheelGeo.dispose();
      const profile = new T.Shape();
      profile.absarc(0, 0, r, 0, Math.PI * 2, false);
      for (let k = 0; k < 5; k++) {
        const a = (k * Math.PI * 2) / 5;
        const opening = new T.Path();
        opening.absarc(
          Math.cos(a) * r * 0.6,
          Math.sin(a) * r * 0.6,
          r * 0.185,
          0,
          Math.PI * 2,
          true,
        );
        profile.holes.push(opening);
      }
      wheelGeo = new T.ExtrudeGeometry(profile, {
        depth: len,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 2,
        curveSegments: 26,
      })
        .translate(0, 0, -len / 2)
        .rotateY(Math.PI / 2);
    }
    const rotor = actuate(
      drum ? "Барабан" : "Диск",
      wheelGeo,
      iron,
      0,
      y,
      0.55,
      "spinX",
    );
    for (const s of [-1, 1]) {
      add(
        rotor,
        cylinderX(r * (drum ? 0.74 : 0.33), 0.009),
        lip,
        s * (len * 0.5 + 0.003),
        0,
        0,
      );
      add(
        rotor,
        cylinderX(r * (drum ? 0.62 : 0.26), 0.012),
        iron,
        s * (len * 0.5 + 0.008),
        0,
        0,
      );
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        add(
          rotor,
          cylinderX(0.013, 0.012, 6),
          brass,
          s * (len * 0.5 + 0.015),
          r * (drum ? 0.48 : 0.23) * Math.cos(a),
          r * (drum ? 0.48 : 0.23) * Math.sin(a),
        );
      }
    }
    for (let k = 0; k < (drum ? 3 : 2); k++) {
      const a = (k * Math.PI * 2) / (drum ? 3 : 2);
      const tooth = actuate(
        "Сменный зуб " + (k + 1),
        box(drum ? 0.18 : 0.12, 0.065, 0.09)
          .translate(drum ? (k - 1) * 0.19 : 0, r, 0)
          .rotateX(a),
        lip,
        0,
        y,
        0.55,
        "spinX",
      );
      tooth.userData.tooth = true;
    }
  } else if (n === 4) {
    const pivot = [0, 0.091, 0.47];
    actuate(
      "Ступица",
      new T.CylinderGeometry(0.098, 0.108, 0.095, 40),
      brass,
      ...pivot,
      "spinY",
    );
    for (const s of [-1, 1]) {
      const arm = actuate(
        "Плечо ротора " + s,
        box(0.56, 0.054, 0.11).translate(s * 0.285, 0, 0),
        iron,
        ...pivot,
        "spinY",
      );
      add(arm, box(0.115, 0.062, 0.135), lip, s * 0.516, 0, 0);
    }
  } else if (n === 2 || n === 5) {
    const axe = n === 2,
      z = axe ? -0.37 : -0.28,
      y = axe ? 0.43 : 0.38;
    for (const s of [-1, 1]) {
      add(
        cover,
        cylinderX(0.083, 0.068),
        iron,
        s * 0.095,
        y - h + 0.05,
        z + 0.13,
      );
    }
    const lever = actuate(
      "Шарнирная стрела",
      sideProfile(
        [
          [-0.055, -0.036],
          [0.62, 0.08],
          [0.72, 0.19],
          [0.04, 0.078],
        ],
        0.087,
      ),
      paint,
      0,
      y,
      z,
      "boom",
    );
    const blade = actuate(
      axe ? "Кованый клюв" : "Клык захвата",
      sideProfile(
        [
          [0.61, 0.095],
          [0.73, 0.22],
          [0.9, 0.17],
          [1.0, -0.055],
          [0.87, 0.049],
          [0.72, 0.06],
        ],
        0.095,
      ),
      lip,
      0,
      y,
      z,
      "boom",
    );
    blade.userData.tip = true;
    add(lever, cylinderX(0.073, 0.22), brass, 0, 0.016, 0.005);
    const ram = piece(
      "Силовой цилиндр",
      "armor",
      vectorBar(V(0, -0.05, -0.14), V(0, 0.05, 0.14), 0.045),
      iron,
      0.17,
      h + 0.033,
      -0.24,
    );
    ram.userData.pressure = true;
    add(ram, vectorBar(V(0, 0.05, 0.14), V(0, 0.11, 0.31), 0.022), lip);
    add(ram, cylinderX(0.038, 0.088), graphite, 0, -0.052, -0.14);
    const hose = new T.CatmullRomCurve3([
      V(0.15, 0.024, -0.3),
      V(0.22, 0.038, -0.18),
      V(0.19, 0.084, 0.01),
      V(0.14, 0.12, 0.08),
    ]);
    add(cover, new T.TubeGeometry(hose, 24, 0.009, 7, false), rubber);
    if (!axe)
      for (const s of [-1, 1])
        piece(
          "Опорная вилка " + s,
          "armor",
          sideProfile(
            [
              [-0.24, -0.035],
              [0.28, -0.04],
              [0.32, -0.029],
              [-0.2, 0.045],
            ],
            0.105,
          ),
          iron,
          s * 0.245,
          0.095,
          0.46,
        );
  } else {
    for (const s of [-1, 1]) {
      const fork = actuate(
        "Подъёмная вилка " + s,
        sideProfile(
          [
            [-0.07, -0.032],
            [0.62, -0.076],
            [0.69, -0.065],
            [0.2, 0.004],
            [-0.06, 0.046],
          ],
          0.105,
        ),
        lip,
        s * 0.22,
        0.115,
        0.115,
        "lift",
      );
      add(fork, cylinderX(0.071, 0.13), iron, 0, 0, 0);
    }
    const scoop = actuate(
      "Лопата",
      sideProfile(
        [
          [-0.04, -0.026],
          [0.34, -0.063],
          [0.37, -0.048],
          [-0.03, 0.04],
        ],
        0.65,
      ),
      paint,
      0,
      0.115,
      0.115,
      "lift",
    );
    veneer(
      scoop,
      add,
      [
        V(-0.318, 0.043, -0.027),
        V(0.318, 0.043, -0.027),
        V(0.318, -0.044, 0.36),
        V(-0.318, -0.044, 0.36),
      ],
      panelScans[n][1],
    );
    actuate(
      "Прижимная челюсть",
      sideProfile(
        [
          [-0.05, -0.025],
          [0.32, 0.08],
          [0.53, -0.075],
          [0.35, 0.015],
        ],
        0.14,
      ),
      iron,
      0,
      0.32,
      0.14,
      "jaw",
    );
    add(
      cover,
      new T.CylinderGeometry(0.034, 0.042, 0.062, 24),
      new T.MeshPhysicalMaterial({
        color: 0xf7a132,
        emissive: 0xff7c12,
        emissiveIntensity: 0.42,
        clearcoat: 1,
      }),
      0.23,
      0.084,
      -0.28,
    );
  }
  return { parts, tools };
}
