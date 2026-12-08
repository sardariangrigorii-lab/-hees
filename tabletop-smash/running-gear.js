import { abrasionMetal } from "./worn-steel.js";
import * as T from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
const TAU = Math.PI * 2;
const clamp = T.MathUtils.clamp;
const smooth = T.MathUtils.smoothstep;
const groove = (p) => Math.abs(p - Math.round(p));
const crownCache = new Map();
function pattern(u, v, id) {
  const lateral = Math.abs(v),
    rows = id === 1 ? 52 : 32 + (id % 3) * 3;
  const phase =
    u * rows +
    lateral * (id === 1 ? 1.64 : 1.04) +
    (v < 0 ? 0.43 : 0) +
    0.07 * Math.sin(TAU * u * 5);
  const main = smooth(groove(phase), 0.045, 0.185);
  const channel = smooth(
    Math.min(Math.abs(lateral - 0.39), Math.abs(lateral - 0.77)),
    id === 1 ? 0.018 : 0.012,
    id === 1 ? 0.06 : 0.046,
  );
  const edge = 1 - 0.104 * Math.pow(lateral, 3.7);
  const siping =
    1 - smooth(groove(phase + 0.24 + 0.04 * Math.sin(v * 18)), 0.012, 0.045);
  return {
    r: edge + (main * channel - 1) * (id === 1 ? 0.023 : 0.065),
    top: main * channel,
    siping,
  };
}
function crownMaterial(id) {
  if (crownCache.has(id)) return crownCache.get(id);
  const W = 1024,
    H = 256,
    c = document.createElement("canvas"),
    n = document.createElement("canvas");
  c.width = n.width = W;
  c.height = n.height = H;
  const ctx = c.getContext("2d"),
    nc = n.getContext("2d"),
    al = ctx.createImageData(W, H),
    nr = nc.createImageData(W, H);
  let seed = 1871 + id;
  const samples = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x / W,
        v = 1 - (y * 2) / H,
        pat = pattern(u, v, id),
        off = y * W + x;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const fleck = seed / 4294967296,
        grain = (fleck - 0.5) * 8,
        wear =
          (1 - Math.abs(v)) * 0.21 +
          0.1 * Math.sin(x * 0.027 + y * 0.037) * Math.sin(y * 0.08);
      const k =
        29 +
        pat.top * (15 + wear * 15) +
        grain +
        (fleck > 0.989 ? 15 : 0) -
        pat.siping * 9;
      al.data.set([k + 2, k + 1, k, 255], off * 4);
      samples[off] = pat.r * 140 - pat.siping * 1.6 + grain * 0.055;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = y * W + x,
        gx =
          (samples[y * W + ((x + 1) % W)] -
            samples[y * W + ((x + W - 1) % W)]) *
          0.27,
        gy =
          (samples[Math.min(H - 1, y + 1) * W + x] -
            samples[Math.max(0, y - 1) * W + x]) *
          0.3,
        den = Math.hypot(gx, gy, 1);
      nr.data.set(
        [
          127.5 - (127.5 * gx) / den,
          127.5 + (127.5 * gy) / den,
          127.5 + 127.5 / den,
          255,
        ],
        k * 4,
      );
    }
  ctx.putImageData(al, 0, 0);
  nc.putImageData(nr, 0, 0);
  const map = new T.CanvasTexture(c),
    norm = new T.CanvasTexture(n);
  map.colorSpace = T.SRGBColorSpace;
  for (const tex of [map, norm]) {
    tex.wrapS = T.RepeatWrapping;
    tex.anisotropy = 8;
  }
  const m = new T.MeshStandardMaterial({
    map,
    normalMap: norm,
    normalScale: new T.Vector2(0.47, 0.47),
    metalness: 0,
    roughness: 0.87,
  });
  crownCache.set(id, m);
  return m;
}
export function tireCrown(wheel, id, r, width) {
  const steps = (id === 1 ? 52 : 32 + (id % 3) * 3) * 6,
    bands = 25,
    pos = [],
    uv = [],
    tri = [];
  for (let k = 0; k <= steps; k++)
    for (let j = 0; j <= bands; j++) {
      const u = k / steps,
        v = (j / bands) * 2 - 1,
        theta = u * TAU,
        rad = pattern(u, v, id).r * r;
      pos.push(v * width * 0.493, Math.cos(theta) * rad, Math.sin(theta) * rad);
      uv.push(u, (v + 1) * 0.5);
      if (k < steps && j < bands) {
        let a = k * (bands + 1) + j,
          b = a + bands + 1;
        tri.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(tri);
  geo.computeVertexNormals();
  const tire = new T.Mesh(geo, crownMaterial(id));
  tire.name = "rubber-crown";
  tire.castShadow = tire.receiveShadow = true;
  wheel.add(tire);
}
// Integrate tread color and fine normals across the angular distance swept during a short shutter.
export function spinFinish(wheel) {
  const tire = wheel.getObjectByName("rubber-crown");
  const material = tire.material.clone(),
    exposure = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.spinExposure = exposure;
    shader.fragmentShader =
      "uniform float spinExposure;\n" + shader.fragmentShader;
    for (const [chunk, sampler, coords] of [
      ["map_fragment", "map", "vMapUv"],
      ["normal_fragment_maps", "normalMap", "vNormalMapUv"],
    ]) {
      const tap = "texture2D( " + sampler + ", " + coords + " )";
      const blurred =
        "(" +
        tap +
        "*0.4+texture2D(" +
        sampler +
        "," +
        coords +
        "+vec2(spinExposure,0.))*0.3+texture2D(" +
        sampler +
        "," +
        coords +
        "-vec2(spinExposure,0.))*0.3)";
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <" + chunk + ">",
        T.ShaderChunk[chunk].replace(tap, blurred),
      );
    }
  };
  material.customProgramCacheKey = () => "rolling-tread-exposure-v1";
  tire.material = material;
  return exposure;
}
const rimAlloy = new T.MeshStandardMaterial({
  color: 0xb6b8b4,
  metalness: 0.88,
  roughness: 0.29,
});
const barrelFinish = new T.MeshStandardMaterial({
  color: 0x565c5e,
  metalness: 0.78,
  roughness: 0.42,
});
export function wheelRim(wheel, id, r, w, s, steel, under, brass, add) {
  // A hollow turned barrel leaves real openings behind the swept spokes.
  const profile = [
    [0.46, 0.26],
    [0.53, 0.26],
    [0.6, 0.36],
    [0.625, 0.52],
    [0.614, 0.572],
    [0.572, 0.575],
    [0.552, 0.492],
    [0.5, 0.36],
    [0.46, 0.34],
    [0.46, 0.26],
  ];
  const barrel = add(
    wheel,
    new T.LatheGeometry(
      profile.map(([rr, x]) => new T.Vector2(rr * r, x * w)),
      56,
    ),
    barrelFinish,
  );
  barrel.rotation.z = (-s * Math.PI) / 2;
  const lip = add(
    wheel,
    new T.TorusGeometry(0.598 * r, 0.016 * r, 7, 56),
    rimAlloy,
    s * 0.563 * w,
  );
  lip.rotation.y = Math.PI / 2;
  const back = add(
    wheel,
    new T.CylinderGeometry(0.5 * r, 0.5 * r, 0.032 * w, 36),
    under,
    s * 0.34 * w,
  );
  back.rotation.z = Math.PI / 2;
  const count = [5, 7, 6, 5, 6, 5][id],
    verts = [],
    faces = [];
  for (let i = 0; i < count; i++) {
    const angle = (i * TAU) / count;
    const start = verts.length / 3;
    for (const [rr, t, half, x] of [
      [0.205, 0, 0.18, 0.59],
      [0.34, 0.075, 0.143, 0.54],
      [0.46, 0.15, 0.082, 0.496],
      [0.575, 0.21, 0.066, 0.551],
    ]) {
      for (const [offset, depth] of [
        [-half, -0.05],
        [-half, 0.0],
        [-half * 0.72, 0.024],
        [half * 0.72, 0.024],
        [half, 0],
        [half, -0.05],
      ]) {
        const phi = angle + s * t + offset;
        verts.push(
          s * w * (x + depth),
          Math.cos(phi) * rr * r,
          Math.sin(phi) * rr * r,
        );
      }
    }
    for (let row = 0; row < 3; row++)
      for (let j = 0; j < 6; j++) {
        const p = start + row * 6 + j,
          q = start + row * 6 + ((j + 1) % 6);
        if (s > 0) faces.push(p, p + 6, q, q, p + 6, q + 6);
        else faces.push(p, q, p + 6, q, q + 6, p + 6);
      }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  // Give the spokes independent geometry; the hub traps the inner ends and the lip covers the outer tips.
  geo.setAttribute(
    "uv",
    new T.Float32BufferAttribute(new Float32Array((verts.length / 3) * 2), 2),
  );
  add(wheel, geo, rimAlloy);
  const valve = add(
    wheel,
    new T.CylinderGeometry(0.014 * r, 0.026 * r, 0.105 * r, 8),
    under,
    s * 0.568 * w,
    0.48 * r,
    0.16 * r,
  );
  valve.rotation.z = -s * 1.23;
  add(
    wheel,
    new T.SphereGeometry(0.023 * r, 9, 6),
    brass,
    s * (0.568 * w + 0.046 * r),
    0.495 * r,
    0.16 * r,
  );
  const balance = add(
    wheel,
    new RoundedBoxGeometry(0.03 * w, 0.12 * r, 0.039 * r, 1, 0.002),
    steel,
    s * 0.573 * w,
    -0.24 * r,
    0.52 * r,
  );
  balance.rotation.x = 0.44;
}
export function chassisDetail(g, id, assets, materials, add, bar) {
  const { steel, under, brass } = materials,
    slim = id === 1 || id === 3,
    w = assets.width * (slim ? 0.29 : 0.48),
    l = assets.length * (slim ? 0.65 : 0.78);
  // Stamped alloy monocoque: a recessed sill and a lower, narrower sump.
  const rings = [
    [-0.54, 0.26, 0.18],
    [-0.43, 0.44, 0.25],
    [-0.19, 0.51, 0.28],
    [0.22, 0.51, 0.25],
    [0.43, 0.39, 0.17],
    [0.53, 0.22, 0.11],
  ];
  const verts = [],
    faces = [];
  for (const [z, r, h] of rings) {
    const p = r * w;
    verts.push(
      -p * 0.75,
      0.065,
      z * l,
      -p,
      0.1,
      z * l,
      -p,
      h,
      z * l,
      p,
      h,
      z * l,
      p,
      0.1,
      z * l,
      p * 0.75,
      0.065,
      z * l,
    );
  }
  for (let j = 0; j < rings.length - 1; j++)
    for (let k = 0; k < 6; k++) {
      let a = j * 6 + k,
        b = j * 6 + ((k + 1) % 6);
      faces.push(a, b, a + 6, b, b + 6, a + 6);
    }
  for (const start of [0, (rings.length - 1) * 6])
    for (let i = 1; i < 5; i++) faces.push(start, start + i, start + i + 1);
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  geo.setAttribute(
    "uv",
    new T.Float32BufferAttribute(
      verts.filter((_, k) => k % 3 !== 1),
      2,
    ),
  );
  const metal = new T.MeshStandardMaterial({
    color: 0x434a4b,
    metalness: 0.71,
    roughness: 0.45,
    side: T.DoubleSide,
  });
  add(g, geo, metal);
  if (id === 1) {
    const belly = new T.Group();
    belly.name = "viper-skid-plates";
    g.add(belly);
    const scuffed = abrasionMetal(0xb3b6b9);
    const socket = new T.MeshStandardMaterial({
      color: 0x15191a,
      roughness: 0.8,
    });
    for (const [z, d, width] of [
      [-0.31, 0.19, 0.47],
      [-0.074, 0.25, 0.64],
      [0.166, 0.21, 0.64],
      [0.349, 0.13, 0.43],
    ]) {
      add(
        belly,
        new RoundedBoxGeometry(w * width, 0.018, d * l, 2, 0.006),
        scuffed,
        0,
        0.056,
        l * z,
      );
      for (const sign of [-1, 1]) {
        for (const end of [-1, 1]) {
          const x = sign * w * width * 0.36,
            at = l * (z + end * d * 0.34);
          add(
            belly,
            new T.CylinderGeometry(0.01, 0.012, 0.005, 12),
            under,
            x,
            0.045,
            at,
          );
          add(
            belly,
            new T.CylinderGeometry(0.007, 0.009, 0.005, 6),
            steel,
            x,
            0.042,
            at,
          );
          add(
            belly,
            new T.CylinderGeometry(0.0036, 0.0036, 0.0015, 6),
            socket,
            x,
            0.0388,
            at,
          );
        }
      }
    }
    for (const sign of [-1, 1]) {
      add(
        belly,
        new RoundedBoxGeometry(0.025, 0.013, l * 0.48, 2, 0.005),
        steel,
        sign * w * 0.22,
        0.043,
        -0.004,
      );
    }
  }
  const lamp = new T.MeshStandardMaterial({
    color: 0xa62314,
    emissive: 0xec3e16,
    emissiveIntensity: 0.75,
    roughness: 0.29,
    metalness: 0.2,
  });
  const zRear = -assets.length * (slim ? 0.43 : 0.479);
  add(
    g,
    new RoundedBoxGeometry(w * 0.67, 0.108, 0.088, 2, 0.016),
    under,
    0,
    0.142,
    zRear,
  );
  for (const side of [-1, 1]) {
    const railX = side * w * 0.43;
    bar(
      g,
      new T.Vector3(railX, 0.13, -l * 0.42),
      new T.Vector3(railX, 0.13, l * 0.34),
      0.018,
      steel,
    );
    const zSign = zRear - 0.04;
    add(
      g,
      new RoundedBoxGeometry(w * 0.13, 0.021, 0.014, 2, 0.004),
      lamp,
      side * w * 0.19,
      0.166,
      zSign,
    );
    for (let k = 0; k < 3; k++) {
      const x = side * w * (0.046 + k * 0.06),
        m = add(
          g,
          new T.CylinderGeometry(0.013, 0.014, 0.013, 6),
          brass,
          x,
          0.117,
          zSign,
        );
      m.rotation.x = Math.PI * 0.5;
    }
  }
  for (let i = 0; i < 6; i++)
    add(
      g,
      new RoundedBoxGeometry(0.012, 0.065, 0.016, 1, 0.003),
      steel,
      (i - 2.5) * 0.032,
      0.145,
      zRear - 0.037,
    );
}
