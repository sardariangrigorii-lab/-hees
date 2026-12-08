const fs = require("node:fs/promises"),
  path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
  });
  try {
    console.log("browser launched");
    const page = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const errors = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on("console", (m) => {
      if (m.type() === "error")
        console.error(m.text(), m.location().url.slice(0, 120));
    });
    const dir = path.join(__dirname, "test-results");
    await fs.mkdir(dir, { recursive: true });
    const url = new URL(
      process.argv[2] ||
        require("node:url").pathToFileURL(
          path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
        ),
    );
    url.searchParams.set("model", "rhino");
    url.hash = "qa";
    if (url.protocol === "file:") {
      const html = await fs.readFile(
        path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
      );
      await page.route("http://arena.test/**", (r) =>
        r.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
      );
    }
    const here =
      url.protocol === "file:"
        ? "http://arena.test/" + url.search + url.hash
        : url.href;
    await page.goto(here, { timeout: 90000 });
    console.log(
      "loaded",
      await page.title(),
      await page.locator("#loading").textContent(),
    );
    await page.waitForFunction(
      () => window.tableTest?.phase === "garage",
      null,
      { timeout: 120000, polling: 100 },
    );
    await page.evaluate(() => {
      tableTest.freezeFrame();
    });
    assert.equal(await page.locator("#name").textContent(), "Cinder Rhino");
    await page.addStyleTag({
      content:
        "#stage{position:fixed;inset:0;z-index:90;min-height:0;border:0;border-radius:0} #stage .stageTop,#stage .stageBottom{visibility:hidden}",
    });
    const identity = () =>
      page.evaluate(() => {
        const model = tableTest.garageModel;
        return {
          version: model.g.getObjectByName("rhino-radiator")?.name || "classic",
          wheels: model.wheels.length,
          tools: model.tools.length,
        };
      });
    for (const angle of ["front", "side", "top"]) {
      await page.evaluate((angle) => {
        const btn = document.querySelector("#angle");
        btn.click();
        if (angle === "front") {
          btn.click();
          btn.click();
          const c = document.querySelector("#view");
          c.dispatchEvent(new WheelEvent("wheel", { deltaY: 30 }));
        }
        tableTest.advanceFrames(1, 0);
      }, angle);
      for (const version of ["new", "classic"]) {
        console.log(angle, version);
        const m = await identity();
        assert.equal(
          m.version,
          version === "new" ? "rhino-radiator" : "classic",
        );
        assert.equal(m.wheels, 4);
        assert.equal(m.tools, 2);
        await page.evaluate(() => tableTest.advanceFrames(1, 0));
        await page
          .locator("#view")
          .screenshot({
            path: path.join(dir, "rhino-" + angle + "-" + version + ".png"),
          });
        await page.evaluate(() =>
          document.querySelector("#rhinoVersion").click(),
        );
      }
    }
    await page.evaluate(() => document.querySelector("#start").click());
    await page.waitForFunction(() => tableTest.phase === "grid");
    const collider = await page.evaluate(() => {
      const b = tableTest.heat.bots[0],
        tool = b.m.tools[0];
      const point = tool.getWorldPosition(b.rig.position.clone());
      tableTest.heat.breakPart(b, point, 200);
      return {
        id: b.id,
        partAttached: tool.parent === b.m.g,
        visible: tool.children.length > 0,
        model: !!b.m.g.getObjectByName("rhino-radiator"),
      };
    });
    assert.deepEqual(collider, {
      id: 2,
      partAttached: false,
      visible: true,
      model: true,
    });
    assert.deepEqual(errors, []);
    console.log(
      "PASS Rhino A/B, four wheels, two independent plough halves, game model and detachable tool",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
