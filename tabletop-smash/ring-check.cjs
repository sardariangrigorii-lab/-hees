const assert = require("node:assert/strict"),
  fs = require("node:fs/promises"),
  path = require("node:path");
const { chromium } = require("playwright-core");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 680 },
    });
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    const html = await fs.readFile(
      path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
    );
    if (!process.argv[2])
      await page.route("http://arena.test/**", (r) =>
        r.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
      );
    const url = new URL(process.argv[2] || "http://arena.test/");
    url.hash = "qa";
    await page.goto(url.href);
    await page.waitForFunction(
      () => window.tableTest?.phase === "garage",
      null,
      { timeout: 120000, polling: 100 },
    );
    await page.selectOption("#mode", "0");
    await page.click("#start");
    await page.evaluate(() => {
      tableTest.freezeFrame();
      tableTest.renderer.setPixelRatio(0.4);
    });
    await page.getByText("Начать раунд →").click();
    await page.evaluate(() => {
      tableTest.advanceFrames(33, 100);
    });
    const land = await page.evaluate(() => {
      const h = tableTest.heat,
        h2 = new h.constructor(
          h.scene,
          0,
          [1, 0],
          (kind, p, n, b) => {
            if (kind === "land" && b.s === 0) hits.push({ p: p.toArray(), n });
          },
          () => {},
          () => {},
        ),
        hits = [];
      const b = h2.bots[0],
        tilt = 0.28,
        roll = 0.21;
      b.body.setTranslation({ x: 0, y: 1.04, z: 0 }, true);
      const q = b.rig.quaternion
        .clone()
        .setFromEuler(b.rig.rotation.clone().set(tilt, 0, roll));
      b.body.setRotation(q, true);
      b.body.setLinvel({ x: 0.25, y: -1.6, z: 0.4 }, true);
      h2.sync(b);
      let peak = 0,
        asym = 0,
        first = null;
      for (let i = 0; i < 80; i++) {
        h2.step([{}, {}]);
        const c = b.m.wheels.map((w) => w.userData.compression || 0);
        peak = Math.max(peak, ...c);
        asym = Math.max(asym, Math.max(...c) - Math.min(...c));
        if (hits.length && !first) first = c;
      }
      const recovered = b.m.wheels.every(
        (w) => (w.userData.compression || 0) < 0.002,
      );
      h2.dispose();
      return { hits, peak, asym, recovered, first };
    });
    assert(
      land.hits.length >= 1 &&
        land.hits.length <= 3 &&
        land.asym > 0.02 &&
        land.recovered,
      JSON.stringify(land),
    );
    const measure = () =>
      page.evaluate(() => {
        const t = tableTest,
          h = t.heat,
          b = h.bots[0],
          c = t.camera,
          arc = t.arena.ringLine.arcs[0],
          pos = b.rig.position.clone(),
          centre = b.exitPoint;
        const proj = (p) => p.clone().project(c).toArray();
        return {
          out: !b.live,
          r: h.r,
          range: Math.hypot(pos.x, pos.z),
          line: arc.visible,
          strength: arc.material.uniforms.level.value,
          exit: !!centre,
          radius: centre?.length(),
          cross: centre && proj(centre),
          car: proj(pos),
          height: c.position.y,
          phase: t.phase,
          score: document.querySelector("#announce").textContent,
        };
      });
    await page.evaluate(() => {
      const t = tableTest,
        h = t.heat,
        b = h.bots[0];
      h.ai = () => ({});
      b.body.setTranslation({ x: 0, y: 0.204, z: h.r - 0.85 }, true);
      b.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      h.sync(b);
      t.advanceFrames(20);
      t.renderer.setPixelRatio(1);
      t.advanceFrames(1, 0);
    });
    const warning = await measure();
    assert(warning.line && !warning.out && warning.strength > 0);
    const dir = path.join(__dirname, "test-results");
    await page.screenshot({ path: path.join(dir, "ring-approach.png") });
    await page.evaluate(() => {
      const t = tableTest;
      t.renderer.setPixelRatio(0.45);
      t.heat.bots[0].body.setLinvel({ x: 0, y: 0, z: 7 }, true);
      t.advanceFrames(42);
      t.renderer.setPixelRatio(1);
      t.advanceFrames(1, 0);
    });
    const exit = await measure();
    assert(
      exit.exit &&
        exit.line &&
        exit.out &&
        exit.range > exit.r &&
        Math.abs(exit.radius - exit.r) < 0.0001,
    );
    assert(
      exit.height > warning.height + 0.65 &&
        [exit.car, exit.cross].every(
          (p) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < 0.93,
        ),
    );
    assert(exit.score.includes("Выезд за линию"));
    await page.screenshot({ path: path.join(dir, "ring-crossing.png") });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ warning, exit, land }));
    console.log(
      "PASS local line, centre crossing, camera framing, asymmetric landing and recovery",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
