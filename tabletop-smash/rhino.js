import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { abrasionMetal } from "./worn-steel.js";
import machineURL from "./rhino-machining.webp";
import paintURL from "./rhino-enamel.webp";

// Coordinates are in the same chassis space as the wheel centres and detachable mount pivots.
const vec = (x, y, z) => new T.Vector3(x, y, z);
const tau = 2 * Math.PI;
let finishes;
function makeFinishes() {
  const paintMap = new T.TextureLoader().load(paintURL);
  paintMap.colorSpace = T.SRGBColorSpace;
  paintMap.wrapS = paintMap.wrapT = T.RepeatWrapping;
  paintMap.anisotropy = 8;
  const brush = new T.TextureLoader().load(machineURL);
  brush.colorSpace = T.SRGBColorSpace;
  brush.wrapS = brush.wrapT = T.RepeatWrapping;
  brush.anisotropy = 8;
  const grain = brush.clone();
  grain.colorSpace = T.NoColorSpace;
  grain.needsUpdate = true;
  const metal = (color, roughness, metalness = 0.88) =>
    new T.MeshStandardMaterial({
      color,
      map: brush,
      roughness,
      roughnessMap: grain,
      metalness,
      bumpMap: grain,
      bumpScale: 0.0012,
      envMapIntensity: 1,
    });
  const paint = new T.MeshPhysicalMaterial({
    map: paintMap,
    color: 0xbb8b76,
    metalness: 0.15,
    roughness: 0.5,
    clearcoat: 0.32,
    clearcoatRoughness: 0.35,
    bumpMap: grain,
    bumpScale: 0.0007,
  });
  return {
    paint,
    blade: abrasionMetal(),
    edge: metal(0xc9c5b7, 0.45),
    graphite: metal(0x343e43, 0.6, 0.69),
    socket: metal(0x141a1d, 0.62, 0.45),
    brass: metal(0xcf9656, 0.47),
    duct: metal(0x5b4741, 0.62),
    rubber: new T.MeshStandardMaterial({ color: 0x151819, roughness: 0.82 }),
  };
}
function mesh(root, geo, mat, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  root.add(m);
  return m;
}
function box(root, w, h, d, x, y, z, mat, r = 0.006) {
  return mesh(
    root,
    new RoundedBoxGeometry(
      w,
      h,
      d,
      2,
      Math.min(r, h * 0.43, w * 0.43, d * 0.43),
    ),
    mat,
    x,
    y,
    z,
  );
}
// Chamfered armour with a full back, bevel, and a separately shaded rubbed edge.
function plate(root, outline, height, depth, bevel, top, rim) {
  const pts = outline.slice();
  if (T.ShapeUtils.area(pts.map(([x, z]) => new T.Vector2(x, z))) > 0)
    pts.reverse();
  const n = pts.length,
    cx = pts.reduce((a, p) => a + p[0], 0) / n,
    cz = pts.reduce((a, p) => a + p[1], 0) / n;
  const corners = pts.map(([x, z]) => {
    const d = Math.hypot(x - cx, z - cz);
    const ix = x + ((cx - x) * bevel) / d,
      iz = z + ((cz - z) * bevel) / d;
    return [
      vec(ix, height(ix, iz), iz),
      vec(x, height(x, z) - bevel * 0.72, z),
      vec(x, height(x, z) - depth, z),
    ];
  });
  const pos = [],
    uv = [],
    g = new T.BufferGeometry();
  function vertex(p) {
    pos.push(p.x, p.y, p.z);
    uv.push(0.5 + p.x * 0.8 + p.y * 0.025, 1.49 - p.z * 1.92);
  }
  function tri(a, b, c) {
    const n = Math.max(
      1,
      Math.min(
        16,
        Math.ceil(
          Math.max(a.distanceTo(b), a.distanceTo(c), b.distanceTo(c)) / 0.055,
        ),
      ),
    );
    const ab = b.clone().sub(a),
      ac = c.clone().sub(a);
    const pt = (i, j) =>
      a
        .clone()
        .addScaledVector(ab, i / n)
        .addScaledVector(ac, j / n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n - i; j++) {
        vertex(pt(i, j));
        vertex(pt(i + 1, j));
        vertex(pt(i, j + 1));
        if (i + j < n - 1) {
          vertex(pt(i + 1, j));
          vertex(pt(i + 1, j + 1));
          vertex(pt(i, j + 1));
        }
      }
  }
  for (let i = 1; i < n - 1; i++) {
    tri(corners[0][0], corners[i][0], corners[i + 1][0]);
    tri(corners[0][2], corners[i + 1][2], corners[i][2]);
  }
  g.addGroup(0, pos.length / 3, 0);
  const first = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const a = corners[i],
      b = corners[(i + 1) % n];
    for (let j = 0; j < 2; j++) {
      tri(a[j], b[j + 1], b[j]);
      tri(a[j], a[j + 1], b[j + 1]);
    }
  }
  g.addGroup(first, pos.length / 3 - first, 1);
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const part = mesh(root, g, [top, rim]);
  part.userData.pressable = true;
  return part;
}
function cylinder(root, x, y, z, r, h, mat, sides = 20) {
  return mesh(root, new T.CylinderGeometry(r, r, h, sides), mat, x, y, z);
}
function fastener(root, x, y, z, r, F, angle = 0) {
  const holder = new T.Group();
  holder.position.set(x, y, z);
  holder.rotation.x = angle;
  holder.userData.trim = "fastener";
  root.add(holder);
  cylinder(holder, 0, 0.001, 0, r * 1.35, 0.004, F.socket);
  cylinder(holder, 0, 0.006, 0, r, 0.009, F.edge, 6);
  cylinder(holder, 0, 0.0108, 0, r * 0.44, 0.001, F.socket, 6);
}
function pipe(root, pts, r, material) {
  return mesh(
    root,
    new T.TubeGeometry(
      new T.CatmullRomCurve3(pts.map((p) => vec(...p))),
      26,
      r,
      8,
    ),
    material,
  );
}
const labels = new Map();
function marking(root, text, w, h, x, y, z, tilt, color = "#eee5cd") {
  const key = text + color;
  if (!labels.has(key)) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = color;
    ctx.font = "900 106px Helvetica, Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    ctx.fillText(text, 256, 69, 498);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    tex.anisotropy = 8;
    labels.set(
      key,
      new T.MeshStandardMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        roughness: 0.65,
      }),
    );
  }
  const m = mesh(root, new T.PlaneGeometry(w, h), labels.get(key), x, y, z);
  m.castShadow = false;
  m.rotation.x = -Math.PI / 2 + tilt;
}
function nozzle(root, s, F) {
  const y = 0.485,
    x = s * 0.217;
  box(root, 0.18, 0.135, 0.137, x, y - 0.026, 0.292, F.graphite, 0.022);
  for (const dx of [-0.065, 0.065])
    fastener(root, x + dx, y + 0.041, 0.29, 0.01, F);
  const profile = [
    [0.052, 0],
    [0.069, 0.018],
    [0.069, 0.045],
    [0.061, 0.05],
    [0.061, 0.125],
    [0.071, 0.13],
    [0.071, 0.149],
    [0.054, 0.151],
    [0.05, 0.113],
    [0.048, 0.081],
  ];
  const tube = mesh(
    root,
    new T.LatheGeometry(
      profile.map(([r, z]) => new T.Vector2(r, z)),
      36,
    ),
    F.duct,
    x,
    y,
    0.299,
  );
  tube.rotation.x = Math.PI / 2;
  for (const z of [0.326, 0.347, 0.378, 0.415]) {
    mesh(root, new T.TorusGeometry(0.064, 0.0037, 6, 36), F.edge, x, y, z);
  }
  const hole = cylinder(root, x, y, 0.384, 0.049, 0.004, F.socket);
  hole.rotation.x = Math.PI / 2;
  for (let j = 0; j < 7; j++) {
    const a = (j * tau) / 7;
    const q = cylinder(
      root,
      x + Math.sin(a) * 0.033,
      y + Math.cos(a) * 0.033,
      0.39,
      0.006,
      0.008,
      F.brass,
      12,
    );
    q.rotation.x = Math.PI / 2;
  }
  const pilot = cylinder(root, x, y, 0.396, 0.014, 0.015, F.brass, 16);
  pilot.rotation.x = Math.PI / 2;
}
export function dressRhino(shells, wheels) {
  const F = (finishes ??= makeFinishes());
  const hidden = new T.MeshBasicMaterial({ visible: false });
  for (const p of shells) {
    p.material = hidden;
    p.clear();
    const root = new T.Group();
    root.position.copy(p.position).multiplyScalar(-1);
    p.add(root);
    const s = Math.sign(p.position.x) || 1;
    const mirror = (poly) => poly.map(([x, z]) => [x * s, z]);
    if (p.userData.shellKind === "tool") {
      const z0 = 0.245,
        z1 = 0.758,
        face = (x, z) => 0.466 - (z - z0) * 0.737 + (Math.abs(x) - 0.3) * 0.035;
      plate(
        root,
        mirror([
          [0.012, z0],
          [0.47, z0],
          [0.608, 0.41],
          [0.603, 0.681],
          [0.53, z1],
          [0.018, z1],
        ]),
        face,
        0.052,
        0.018,
        F.blade,
        F.edge,
      );
      // Welded reinforcement rib and the separate replaceable leading edge follow the plough slope.
      plate(
        root,
        mirror([
          [0.425, 0.276],
          [0.459, 0.282],
          [0.516, 0.629],
          [0.48, 0.65],
        ]),
        (x, z) => face(x, z) + 0.019,
        0.021,
        0.006,
        F.graphite,
        F.edge,
      );
      plate(
        root,
        mirror([
          [0.02, 0.669],
          [0.6, 0.663],
          [0.586, 0.709],
          [0.525, 0.764],
          [0.02, 0.764],
        ]),
        (x, z) => face(x, z) + 0.009,
        0.025,
        0.006,
        F.edge,
        F.blade,
      );
      for (const x of [0.083, 0.313, 0.526])
        fastener(
          root,
          s * x,
          face(s * x, 0.696) + 0.011,
          0.696,
          0.012,
          F,
          0.637,
        );
      for (const x of [0.038, 0.067])
        plate(
          root,
          mirror([
            [x, 0.33],
            [x + 0.013, 0.33],
            [x + 0.013, 0.48],
            [x, 0.48],
          ]),
          (a, z) => face(a, z) + 0.003,
          0.003,
          0.001,
          F.paint,
          F.paint,
        );
      if (s > 0)
        marking(
          root,
          "03",
          0.135,
          0.07,
          0.357,
          face(0.357, 0.543) + 0.004,
          0.543,
          0.635,
          "#e1d6be",
        );
      plate(
        root,
        mirror([
          [0.073, 0.277],
          [0.12, 0.279],
          [0.157, 0.327],
          [0.154, 0.58],
          [0.122, 0.636],
          [0.083, 0.618],
        ]),
        (x, z) => face(x, z) + 0.021,
        0.025,
        0.009,
        F.blade,
        F.edge,
      );
      for (const z of [0.358, 0.55])
        fastener(
          root,
          s * 0.116,
          face(s * 0.116, z) + 0.023,
          z,
          0.009,
          F,
          0.635,
        );
      const brace = box(
        root,
        0.176,
        0.093,
        0.162,
        s * 0.222,
        0.393,
        0.306,
        F.graphite,
        0.014,
      );
      brace.rotation.x = 0.22;
      const hosePoints = [
        [s * 0.306, 0.402, 0.125],
        [s * 0.38, 0.441, 0.16],
        [s * 0.381, 0.46, 0.239],
        [s * 0.309, 0.452, 0.3],
      ];
      pipe(root, hosePoints, 0.018, F.rubber);
      for (const z of [0.248, 0.264, 0.279]) {
        const collar = cylinder(
          root,
          s * (0.38 - (z - 0.239) * 0.85),
          0.455,
          z,
          0.022,
          0.01,
          F.edge,
          12,
        );
        collar.rotation.x = Math.PI / 2;
      }
      nozzle(root, s, F);
    } else if (p.userData.shellKind === "armor") {
      const roof = (x, z) =>
        0.516 + (z + 0.31) * 0.038 - (Math.abs(x) - 0.23) * 0.115;
      const poly = [
        [0.116, -0.681],
        [0.32, -0.69],
        [0.438, -0.565],
        [0.443, -0.182],
        [0.356, -0.092],
        [0.133, -0.145],
        [0.095, -0.28],
      ];
      plate(
        root,
        mirror(poly),
        (x, z) => roof(x, z) - 0.028,
        0.105,
        0.019,
        F.graphite,
        F.edge,
      );
      plate(root, mirror(poly), roof, 0.043, 0.018, F.paint, F.edge);
      for (const [x, z] of [
        [0.157, -0.622],
        [0.367, -0.547],
        [0.378, -0.219],
        [0.155, -0.189],
      ])
        fastener(root, s * x, roof(s * x, z) + 0.002, z, 0.01, F);
      for (let j = 0; j < 4; j++) {
        const z = -0.49 + j * 0.044;
        const v = box(
          root,
          0.132,
          0.013,
          0.022,
          s * 0.265,
          roof(s * 0.265, z) + 0.007,
          z,
          F.graphite,
          0.003,
        );
        v.rotation.x = -0.19;
        v.rotation.y = s * 0.15;
      }
      marking(
        root,
        s > 0 ? "RHINO" : "CINDER",
        0.169,
        0.037,
        s * 0.264,
        roof(s * 0.264, -0.557) + 0.007,
        -0.557,
        -0.038,
      );
    } else {
      const outline = [
        [-0.36, -0.761],
        [0.36, -0.761],
        [0.438, -0.62],
        [0.412, 0.18],
        [0.337, 0.314],
        [-0.337, 0.314],
        [-0.412, 0.18],
        [-0.438, -0.62],
      ];
      plate(root, outline, () => 0.309, 0.119, 0.024, F.graphite, F.edge);
      const spine = [
        [-0.105, -0.711],
        [0.105, -0.711],
        [0.122, -0.53],
        [0.126, 0.133],
        [0.083, 0.277],
        [-0.083, 0.277],
        [-0.126, 0.133],
        [-0.122, -0.53],
      ];
      plate(root, spine, () => 0.488, 0.146, 0.011, F.graphite, F.edge);
      box(root, 0.191, 0.021, 0.36, 0, 0.508, -0.259, F.socket).name =
        "rhino-radiator";
      for (let k = 0; k < 13; k++) {
        const slat = box(
          root,
          0.171,
          0.016,
          0.013,
          0,
          0.522,
          -0.419 + k * 0.026,
          F.edge,
          0.002,
        );
        slat.rotation.x = -0.25;
        slat.userData.trim = "strip";
      }
      box(root, 0.138, 0.017, 0.106, 0, 0.507, 0.01, F.paint);
      marking(root, "R / 03", 0.12, 0.037, 0, 0.518, 0.008, 0);
      for (const side of [-1, 1]) {
        const s = side;
        plate(
          root,
          [
            [0.132 * s, -0.073],
            [0.36 * s, -0.06],
            [0.429 * s, 0.023],
            [0.402 * s, 0.211],
            [0.312 * s, 0.286],
            [0.153 * s, 0.226],
          ],
          (x, z) => 0.445 - z * 0.11,
          0.08,
          0.019,
          F.paint,
          F.graphite,
        );
        pipe(
          root,
          [
            [s * 0.113, 0.485, -0.54],
            [s * 0.079, 0.547, -0.598],
            [s * 0.054, 0.49, -0.694],
            [s * 0.055, 0.353, -0.728],
          ],
          0.013,
          F.rubber,
        );
        pipe(
          root,
          [
            [s * 0.37, 0.352, 0.073],
            [s * 0.333, 0.437, 0.147],
            [s * 0.243, 0.435, 0.219],
            [s * 0.212, 0.347, 0.308],
          ],
          0.012,
          F.brass,
        );
        box(root, 0.105, 0.07, 0.045, s * 0.263, 0.34, -0.725, F.socket);
        for (let j = 0; j < 3; j++)
          box(
            root,
            0.017,
            0.043,
            0.008,
            s * 0.263 + (j - 1) * 0.025,
            0.34,
            -0.751,
            F.duct,
            0.002,
          );
      }
    }
  }
  for (const wheel of wheels) {
    const s = Math.sign(wheel.position.x),
      r = wheel.userData.radius,
      w = wheel.userData.width;
    const cap = cylinder(
      wheel,
      s * w * 0.61,
      0,
      0,
      r * 0.325,
      0.029,
      F.graphite,
      36,
    );
    cap.rotation.z = Math.PI / 2;
    const ring = mesh(
      wheel,
      new T.TorusGeometry(r * 0.306, 0.005, 7, 40),
      F.edge,
      s * w * 0.654,
      0,
      0,
    );
    ring.rotation.y = Math.PI / 2;
    for (let j = 0; j < 8; j++) {
      const a = (j * tau) / 8;
      const bolt = cylinder(
        wheel,
        s * w * 0.668,
        r * 0.255 * Math.cos(a),
        r * 0.255 * Math.sin(a),
        0.008,
        0.009,
        F.edge,
        6,
      );
      bolt.rotation.z = Math.PI / 2;
    }
    const hub = cylinder(
      wheel,
      s * w * 0.667,
      0,
      0,
      r * 0.146,
      0.025,
      F.graphite,
      12,
    );
    hub.rotation.z = Math.PI / 2;
    const seal = cylinder(
      wheel,
      s * w * 0.71,
      0,
      0,
      r * 0.085,
      0.009,
      F.socket,
      8,
    );
    seal.rotation.z = Math.PI / 2;
  }
}
