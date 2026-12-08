const { chromium } = require("playwright-core");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
(async () => {
  const errors = [],
    requests = [];
  const input = fs.readFileSync(
    process.env.TABLETOP_HTML ||
      path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
  );
  const dir =
    process.env.TABLETOP_SCREENSHOTS || path.join(__dirname, "test-results");
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
  });
  try {
    console.log("browser ready");
    const page = await browser.newPage({
      viewport: { width: 1152, height: 720 },
      deviceScaleFactor: 1,
    });
    await page.route("http://arena.test/**", (r) =>
      r.fulfill({ contentType: "text/html; charset=utf-8", body: input }),
    );
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error("PAGE", e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error") {
        errors.push(m.text());
        console.error("CONSOLE", m.text().slice(0, 1200));
      }
    });
    page.on("request", (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith("http://arena.test/"))
        requests.push(r.url());
    });
    await page.goto("http://arena.test/#qa");
    console.log(
      "load",
      await page.evaluate(() => [
        location.href,
        document.getElementById("loading")?.textContent,
        document.title,
      ]),
    );
    await page.waitForFunction(
      () => window.tableTest?.phase === "garage",
      null,
      { timeout: 120000, polling:100 },
    );
    console.log("garage ready");
    await page.locator(".card").nth(2).click();
    await page.locator("#angle").click();
    await page.screenshot({ path: path.join(dir, "garage-materials.png") });
    await page.locator("#mode").selectOption("0");
    await page.locator("#start").click();
    assert.equal(await page.locator("#cam").getAttribute("data-view"), "chase");
    await page.evaluate(() => {
      tableTest.freezeFrame();
      tableTest.renderer.setPixelRatio(0.35);
    });
    await page.getByText("Начать раунд →").click();
    await page.evaluate(() => {
      tableTest.advanceFrames(33, 100);
      tableTest.renderer.setPixelRatio(1);
    });
    await page.waitForFunction(() => tableTest.phase === "live");
    await page.evaluate(() => {
      tableTest.freezeFrame();
    });
    async function pick(id) {
      await page.evaluate((id) => {
        document.querySelector("#cam").click();
        const menu = document.querySelector("#camMenu");
        if (menu.hidden) throw Error("Camera menu hidden");
        menu.querySelector('[data-view="' + id + '"]').click();
        tableTest.advanceFrames(1, 0);
      }, id);
    }
    // Two equal-spaced chassis approach each other. Ignition and impact callbacks are the game's own.
    await page.evaluate(() => {
      const h = tableTest.heat,
        [a, b] = h.bots;
      function park(bot, x, z, yaw) {
        bot.body.setTranslation({ x, y: 0.209, z }, true);
        bot.body.setRotation(
          { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
          true,
        );
        bot.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        h.sync(bot);
      }
      park(a, -0.08, -1.05, 0);
      park(b, 0.22, 1.05, Math.PI);
      b.body.setLinvel({ x: 0, y: 0, z: -3.8 }, true);
      a.body.setLinvel({ x: 0, y: 0, z: 3.1 }, true);
      for (let i = 0; i < 8; i++) {
        h.step([{ a: true }, { x: 0, z: -1 }]);
        tableTest.fx.step(1 / 60);
      }
      // Trigger the normal flare ability while the two robots are in striking distance.
      h.input(a, { a: true, b: true });
      tableTest.fx.step(0.07);
      const p = b.m.parts.find(
        (p) => p.userData.kind === "armor" && p.parent === b.m.g,
      );
      h.breakPart(b, p.getWorldPosition(b.rig.position.clone()), 200);
      tableTest.fx.step(0.12);
      document.querySelector("#announce").textContent = "";
    });
    console.log("encounter staged");
    const result = {};
    for (const view of ["table", "top", "hood", "chase"]) {
      await pick(view);
      result[view] = await page.evaluate(() => {
        const b = tableTest.heat.bots[0],
          c = tableTest.camera,
          p = b.rig.position.clone();
        const a = p.clone().add({ x: 0, y: 0, z: -0.8 }).project(c),
          z = p.clone().add({ x: 0, y: 0, z: 0.8 }).project(c);
        return {
          position: c.position.toArray(),
          forward: c.getWorldDirection(p).toArray(),
          pixels: Math.hypot(
            ((a.x - z.x) * innerWidth) / 2,
            ((a.y - z.y) * innerHeight) / 2,
          ),
          fx: tableTest.fx.pyro.order.length,
          film: tableTest.fx.pyro.film.slots.filter((s) => s.mesh.visible)
            .length,
        };
      });
      console.log(view, result[view]);
      await page.screenshot({
        path: path.join(dir, "battle-" + view + ".png"),
      });
    }
    assert(result.top.pixels > result.table.pixels * 2.35);
    assert(
      result.chase.position[1] > 0.8 &&
        result.hood.position[1] < result.chase.position[1],
    );
    assert(result.hood.fx > 0 && result.hood.film > 0);
    await page.keyboard.press("2");
    await page.evaluate(() => tableTest.advanceFrames(1, 0));
    assert.equal(await page.locator("#cam").getAttribute("data-view"), "hood");
    // Exercise vehicle-relative gas, steering and reverse through keyboard events.
    await page.evaluate(() => {
      const h = tableTest.heat,
        b = h.bots[0];
      // Use a clear lane away from the loose panel and begin with tires gripping.
      b.skidUntil = 0;
      b.body.setTranslation({ x: 2, y: 0.207, z: -1 }, true);
      b.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      h.sync(b);
      h.bots[1].body.setTranslation({ x: -4, y: 0.21, z: -2 }, true);
    });
    await page.keyboard.down("w");
    await page.evaluate(() => tableTest.advanceFrames(16));
    await page.keyboard.up("w");
    assert(
      await page.evaluate(() => tableTest.heat.bots[0].body.linvel().z > 0.2),
    );
    await page.keyboard.down("d");
    await page.evaluate(() => tableTest.advanceFrames(8));
    await page.keyboard.up("d");
    assert(
      await page.evaluate(() => tableTest.heat.bots[0].body.angvel().y < -0.1),
    );
    await page.keyboard.down("s");
    await page.evaluate(() => tableTest.advanceFrames(28));
    await page.keyboard.up("s");
    assert(
      await page.evaluate(() => {
        const h = tableTest.heat,
          b = h.bots[0],
          f = h.pose(b).f,
          v = b.body.linvel();
        return v.x * f.x + v.z * f.z < -0.1;
      }),
    );
    await page.evaluate(() =>
      document.querySelectorAll(".seat .join:not(.pick)")[1].click(),
    );
    assert.equal(await page.locator("#cam").getAttribute("data-view"), "table");
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log(JSON.stringify(result));
    console.log(
      "PASS driving cameras, multitouch handoff, animated fire, impact and offline loading",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
