import * as T from "three";
import shapes from "./dent-shapes.json";

const masks = shapes.tiles.map((v) =>
  Uint8Array.from(atob(v), (c) => c.charCodeAt(0)),
);
const size = shapes.size,
  finishCache = new WeakMap(),
  sampleCache = new WeakMap();
function lookup(tile, x, y, channel = 0) {
  if (Math.abs(x) >= 1 || Math.abs(y) >= 1) return channel ? 0 : 16;
  const u = (x + 1) * 0.5 * (size - 1),
    v = (y + 1) * 0.5 * (size - 1),
    i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j,
    k = (j * size + i) * 2 + channel;
  return (
    (tile[k] * (1 - a) + tile[k + 2] * a) * (1 - b) +
    (tile[k + 2 * size] * (1 - a) + tile[k + 2 * size + 2] * a) * b
  );
}
function wornMaterial(original) {
  if (finishCache.has(original)) return finishCache.get(original);
  const m = original.clone();
  m.onBeforeCompile = (shader, renderer) => {
    original.onBeforeCompile(shader, renderer);
    shader.vertexShader =
      "attribute float pressWear; varying float worn;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nworn=pressWear;",
      );
    shader.fragmentShader =
      "varying float worn;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          "#include <color_fragment>\nfloat bare=clamp(worn,0.,.78); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.21,.195,.17),bare);",
        )
        .replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.47,bare);",
        )
        .replace(
          "#include <metalnessmap_fragment>",
          "#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.87,bare);",
        );
  };
  m.customProgramCacheKey = () => original.customProgramCacheKey() + "-pressed";
  finishCache.set(original, m);
  return m;
}
export function prepareDamage(b) {
  b.dents = [];
  for (const shell of b.m.g.children.filter((m) => m.userData.shellKind)) {
    const meshes = shell.material.visible === false ? [] : [shell];
    shell.traverse((o) => {
      if (o !== shell && o.userData.pressable) meshes.push(o);
    });
    shell.pressMeshes = meshes;
    for (const m of meshes) {
      const base = m.geometry;
      m.undamagedGeometry = base;
      const geo = (m.geometry = base.clone());
      geo.setAttribute(
        "pressWear",
        new T.BufferAttribute(
          new Float32Array(geo.attributes.position.count),
          1,
        ),
      );
      for (const name of ["position", "normal", "pressWear"])
        geo.attributes[name].setUsage(T.DynamicDrawUsage);
      geo.computeBoundingBox();
      if (!sampleCache.has(base)) {
        const p = base.attributes.position,
          cells = new Set(),
          samples = [];
        for (let i = 0; i < p.count; i++) {
          const key =
            (Math.round(p.getX(i) * 24) + 128) * 65536 +
            (Math.round(p.getY(i) * 24) + 128) * 256 +
            Math.round(p.getZ(i) * 24) +
            128;
          if (!cells.has(key)) {
            cells.add(key);
            samples.push(i);
          }
        }
        sampleCache.set(base, samples);
      }
      m.pressSamples = sampleCache.get(base);
      m.material = Array.isArray(m.material)
        ? m.material.map(wornMaterial)
        : wornMaterial(m.material);
    }
  }
}
export function dentPanel(bot, shell, spot, outward, tangent, power, tick) {
  if (!shell?.pressMeshes?.length || power < 0.42 || bot.dents.length >= 48)
    return false;
  shell.updateWorldMatrix(true, true);
  const dir = outward.clone().normalize(),
    ray = new T.Raycaster(
      spot.clone().addScaledVector(dir, 0.26),
      dir.clone().negate(),
      0,
      0.72,
    );
  let hit = ray.intersectObjects(shell.pressMeshes, false)[0];
  if (!hit) {
    let best = 0.18 ** 2;
    const sample = new T.Vector3(),
      n = new T.Vector3();
    for (const m of shell.pressMeshes) {
      const at = m.worldToLocal(spot.clone()),
        p = m.geometry.attributes.position,
        ns = m.geometry.attributes.normal;
      const localOut = dir
        .clone()
        .transformDirection(m.matrixWorld.clone().invert());
      for (const i of m.pressSamples) {
        sample.fromBufferAttribute(p, i);
        const d = sample.distanceToSquared(at);
        if (d >= best || n.fromBufferAttribute(ns, i).dot(localOut) < 0.14)
          continue;
        best = d;
        hit = {
          object: m,
          point: m.localToWorld(sample.clone()),
          face: { normal: n.clone() },
        };
      }
    }
    if (!hit) return false;
  }
  const panel = hit.object,
    geo = panel.geometry,
    original = panel.undamagedGeometry,
    centre = panel.worldToLocal(hit.point.clone());
  const normal = hit.face.normal.clone().normalize();
  const seed = bot.id * 7 + bot.dents.length * 13 + Math.round(centre.z * 18);
  const angle = Math.sin(seed * 17.53) * Math.PI;
  const u = tangent
    .clone()
    .transformDirection(panel.matrixWorld.clone().invert())
    .projectOnPlane(normal);
  if (u.lengthSq() < 0.04)
    u.set(Math.cos(angle), 0.147, Math.sin(angle)).projectOnPlane(normal);
  u.normalize();
  const v = normal.clone().cross(u).normalize();
  const grazing = Math.min(1, tangent.length() / 9);
  const wide = 0.092 + 0.027 * Math.min(3.2, power);
  const rx = wide * (1.12 + grazing * 0.95),
    ry = wide * (0.96 - 0.32 * grazing);
  const depth = Math.min(0.047, wide * 0.3, 0.008 + power * 0.012);
  const index = Math.abs(seed) % masks.length,
    tile = masks[grazing > 0.7 ? 1 + (index % 2) : index];
  const pos = geo.attributes.position,
    rest = original.attributes.position,
    norm = original.attributes.normal;
  const indices = [],
    deltas = [],
    deltaN = [],
    wear = [],
    point = new T.Vector3(),
    n0 = new T.Vector3();
  for (let i = 0; i < pos.count; i++) {
    point.fromBufferAttribute(rest, i).sub(centre);
    const x = point.dot(u) / rx,
      y = point.dot(v) / ry;
    if (
      Math.abs(x) >= 1 ||
      Math.abs(y) >= 1 ||
      Math.abs(point.dot(normal)) > 0.092
    )
      continue;
    const h = (lookup(tile, x, y) - 16) / 231;
    if (Math.abs(h) < 0.0008) continue;
    const originalPos = new T.Vector3().fromBufferAttribute(rest, i);
    const current = new T.Vector3().fromBufferAttribute(pos, i);
    const remaining = Math.max(0, 0.077 - current.sub(originalPos).length());
    const d = Math.min(depth, remaining);
    const hx =
      ((lookup(tile, x + 0.025, y) - lookup(tile, x - 0.025, y)) * d) /
      (231 * 0.05 * rx);
    const hy =
      ((lookup(tile, x, y + 0.025) - lookup(tile, x, y - 0.025)) * d) /
      (231 * 0.05 * ry);
    n0.fromBufferAttribute(norm, i);
    const alignment = n0.dot(normal);
    indices.push(i);
    deltas.push(-normal.x * h * d, -normal.y * h * d, -normal.z * h * d);
    deltaN.push(
      (u.x * hx + v.x * hy) * alignment,
      (u.y * hx + v.y * hy) * alignment,
      (u.z * hx + v.z * hy) * alignment,
    );
    wear.push(
      (lookup(tile, x, y, 1) / 255) * Math.min(0.85, 0.23 + power * 0.17),
    );
  }
  if (!indices.length) return false;
  bot.dents.push({
    panel,
    time: tick,
    applied: 0,
    indices: new Uint32Array(indices),
    delta: new Float32Array(deltas),
    normal: new Float32Array(deltaN),
    wear: new Float32Array(wear),
  });
  return true;
}
export function showDents(b, time) {
  if (b.dentTime === time && b.dentCount === b.dents.length) return;
  b.dentTime = time;
  b.dentCount = b.dents.length;
  for (const d of b.dents) {
    const t = T.MathUtils.clamp((time - d.time + 0.011) / 0.045, 0, 1),
      progress = 1 - (1 - t) ** 3,
      amount = progress - d.applied;
    if (!amount) continue;
    d.applied = progress;
    const { position, normal, pressWear } = d.panel.geometry.attributes;
    for (let k = 0; k < d.indices.length; k++) {
      const i = d.indices[k];
      pressWear.array[i] += amount * d.wear[k];
      for (let j = 0; j < 3; j++) {
        position.array[i * 3 + j] += amount * d.delta[k * 3 + j];
        normal.array[i * 3 + j] += amount * d.normal[k * 3 + j];
      }
    }
    position.needsUpdate = normal.needsUpdate = pressWear.needsUpdate = true;
  }
}
