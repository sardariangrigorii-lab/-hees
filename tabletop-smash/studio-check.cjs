// [ТЗ3 16.2] Regression checks on the actual gallery, convex tool colliders and inverted drive.
const assert = require("node:assert/strict"),
  path = require("node:path"),
  fs = require("node:fs/promises");
const { chromium } = require("playwright-core");
const openGame = require("./test-page.cjs");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: [
      "--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"),
      "--enable-unsafe-swiftshader",
    ],
  });
  try {
    const page = await browser.newPage({
        viewport: { width: 1280, height: 840 },
      }),
      errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const url = new URL(
      "file://" + path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
    );
    url.hash = "qa";
    if (process.env.TABLETOP_SPRINGS)
      url.searchParams.set("vehicle", "raycast");
    await openGame(page, url.href);
    await page.waitForFunction(() => window.tableTest?.phase === "garage");
    await page.evaluate(() => tableTest.freezeFrame());
    await fs.mkdir(path.join(__dirname, "test-results"), { recursive: true });
    const result = [];
    for (let id = 6; id < 12; id++) {
      await page
        .locator(".card")
        .nth(id)
        .evaluate((x) => x.click());
      await page.evaluate(() => tableTest.advanceFrames(1, 0));
      await page
        .locator("#view")
        .screenshot({
          path: path.join(__dirname, "test-results", "studio-" + id + ".jpg"),
        });
      await page.selectOption("#mode", "0");
      await page.locator("#start").evaluate((x) => x.click());
      await page.waitForFunction(() => tableTest.phase === "grid");
      const data = await page.evaluate((id) => {
        const h = tableTest.heat,
          [b, v] = h.bots,
          reset = (body, x, y, z, rotation) => {
            body.setTranslation({ x, y, z }, true);
            body.setRotation(rotation, true);
            body.setLinvel({ x: 0, y: 0, z: 0 }, true);
            body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          };
        const q = { x: 0, y: 0, z: 0, w: 1 };
        reset(b.body, 0, 0.24, -1.2, q);
        reset(v.body, 0, 0.24, 0.68, q);
        h.sync(b);
        h.sync(v);
        for (let i = 0; i < 30; i++) h.step([{}, {}]);
        let rotation = 0,
          dmg = 0;
        for (let i = 0; i < 110; i++) {
          h.step([
            {
              x: 0,
              z: i > 40 ? 1 : 0,
              a: id === 8 ? i % 50 === 44 : true,
              b: id === 9 || id === 11 || i === 90,
            },
            {},
          ]);
          rotation = Math.max(
            rotation,
            ...b.m.tools.map(
              (x) => Math.abs(x.rotation.x) + Math.abs(x.rotation.y),
            ),
          );
          dmg = Math.max(dmg, v.dmg);
        }
        let inverted;
        if (id === 7) {
          reset(b.body, 0, 0.25, -2.5, { x: 0, y: 0, z: 1, w: 0 });
          reset(v.body, 3, 0.24, 2, q);
          h.sync(b);
          h.sync(v);
          for (let i = 0; i < 192; i++)
            h.step([{ x: 0, z: i < 145 ? 0 : 0.45, a: true }, {}]);
          inverted = {
            live: b.live,
            flip: b.flipped,
            z: b.body.translation().z,
            up: h.pose(b).u.y,
          };
        }
        return {
          id,
          tools: b.m.tools.length,
          wheels: b.m.wheels.length,
          rotation,
          dmg,
          inverted,
          finite: [b, v].every((x) => Number.isFinite(x.body.translation().y)),
        };
      }, id);
      console.log(JSON.stringify(data));
      result.push(data);
      assert(
        data.finite &&
          data.wheels === 4 &&
          data.tools >= 2 &&
          data.rotation > 0.05,
      );
      if (id === 7)
        assert(
          data.inverted.live &&
            data.inverted.flip === 0 &&
            data.inverted.z > -2.25 &&
            data.inverted.up < -0.5,
          "Drum must drive on its roof",
        );
      await page.locator("#pause").evaluate((x) => x.click());
      await page
        .getByText("В ангар", { exact: true })
        .evaluate((x) => x.click());
    }
    assert.equal(result.length, 6);
    assert.deepEqual(errors, []);
    console.log(
      "PASS six showroom models, moving colliders, live combat and inverted Drum",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
