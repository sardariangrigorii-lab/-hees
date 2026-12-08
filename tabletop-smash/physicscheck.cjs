const { chromium } = require("playwright-core"),
  fs = require("fs"),
  assert = require("node:assert/strict"),
  http = require("http");
const path = require("node:path");
const localHtml =
  process.env.TABLETOP_HTML ||
  path.join(__dirname, "dist", "Tabletop-Smash-Arena.html");
const captures =
  process.env.TABLETOP_SCREENSHOTS || path.join(__dirname, "test-results");
fs.mkdirSync(captures, { recursive: true });
(async () => {
  let br, srv;
  try {
    const input = fs.readFileSync(localHtml),
      errors = [];
    srv = http.createServer((req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(input);
    });
    await new Promise((ok, fail) => {
      srv.on("error", fail);
      srv.listen(0, "127.0.0.1", ok);
    });
    br = await chromium.launch({
      executablePath:
        process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
      args: ["--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"), "--enable-unsafe-swiftshader"],
    });
    const pg = await br.newPage({
      viewport: { width: 950, height: 660 },
      deviceScaleFactor: 1,
    });
    pg.setDefaultTimeout(120000);
    pg.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await pg.addInitScript(() => {
      window.mockPads = Array.from({ length: 6 }, (_, index) => ({
        index,
        axes: [0, 0],
        buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
      }));
      Object.defineProperty(navigator, "getGamepads", {
        value: () => mockPads,
      });
    });
    await pg.goto("http://127.0.0.1:" + srv.address().port + "/#qa");
    await pg.waitForFunction(() => window.tableTest?.phase === "garage");
    if (process.env.TABLETOP_QA_SCALE)
      await pg.evaluate(
        (value) => tableTest.renderer.setPixelRatio(value),
        Number(process.env.TABLETOP_QA_SCALE),
      );
    await pg.locator("#start").click();
    await pg.waitForFunction(() => tableTest.phase === "grid");
    await pg.evaluate(() =>
      mockPads.forEach((x) => (x.buttons[0].pressed = true)),
    );
    await pg.waitForFunction(() =>
      tableTest.owners.every((o) => typeof o === "number"),
    );
    await pg.evaluate(() => {
      mockPads[1].buttons[5].pressed = true;
    });
    await pg.waitForFunction(
      () =>
        tableTest.heat.bots[tableTest.owners.indexOf(1)].id ===
        (tableTest.owners.indexOf(1) + 1) % 6,
    );
    console.log(
      "six virtual pads independently assigned",
      await pg.evaluate(() => ({
        owners: tableTest.owners,
        order: tableTest.heat.order,
      })),
    );
    await pg.evaluate(
      () => (
        mockPads.forEach((p) => p.buttons.forEach((b) => (b.pressed = false))),
        (mockPads[0].buttons[9].pressed = true)
      ),
    );
    await pg.waitForFunction(() => tableTest.phase === "live");
    await pg.evaluate(() => {
      window.missing = mockPads.pop();
    });
    await pg.waitForFunction(() => tableTest.phase === "linkwait");
    const paused = await pg.evaluate(() => tableTest.heat.t);
    await pg.waitForTimeout(180);
    assert.equal(await pg.evaluate(() => tableTest.heat.t), paused);
    await pg.evaluate(() => mockPads.push(window.missing));
    await pg.waitForFunction(() => tableTest.phase === "live");
    const data = await pg.evaluate(() => {
      const h = tableTest.heat,
        none = h.bots.map(() => ({})),
        hitLog = [],
        orig = h.fx;
      h.fx = (k, ...args) => {
        hitLog.push(k);
        orig(k, ...args);
      };
      function park() {
        for (const b of h.bots) {
          b.body.setTranslation({ x: -6 + b.s * 2.35, y: 0.213, z: -4 }, true);
          b.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
          b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
          b.trigger = {};
          b.off = 0;
          b.weapon = 0;
          b.skill = 0;
          b.braked = 0;
          b.spin = 0;
          b.horns = 12;
          h.sync(b);
        }
      }
      function pair(id) {
        park();
        const a = h.bots.find((b) => b.id === id),
          b = h.bots.find((b) => b.id === (id + 1) % 6);
        a.body.setTranslation({ x: 0, y: 0.21, z: 0 }, true);
        b.body.setTranslation({ x: 0, y: 0.21, z: 1.26 }, true);
        h.sync(a);
        h.sync(b);
        return [a, b];
      }
      const stats = {};
      let [a, b] = pair(2);
      h.input(a, { a: true, b: true });
      stats.heat = b.heat;
      stats.fuel = a.fuel;
      [a, b] = pair(3);
      h.input(a, { a: true });
      h.input(a, { a: true, b: true });
      stats.grip = a.grip === b;
      stats.stun = b.off > h.t;
      a.grip = null;
      [a, b] = pair(4);
      for (let i = 0; i < 190; i++) h.input(a, { a: true });
      stats.spin = a.spin;
      h.input(a, { b: true });
      stats.brake = a.spin;
      [a, b] = pair(5);
      h.input(a, { a: true, b: true });
      stats.lift = b.body.linvel().y;
      stats.ice = h.ice.length;
      stats.ammo = a.horns;
      [a, b] = pair(0);
      h.input(a, { b: true });
      stats.brace = a.brace > h.t;
      [a, b] = pair(1);
      h.input(a, { b: true, x: 1 });
      stats.dodge = a.body.linvel().x;
      park();
      for (const bot of h.bots) {
        bot.heat = 0;
        bot.off = 0;
        bot.brace = 0;
        bot.grip = null;
      }
      const timer = performance.now();
      for (let i = 0; i < 13200 && !h.closed; i++) h.step([]);
      stats.seconds = h.t;
      stats.outs = h.outs.length;
      stats.roundClosed = h.closed;
      stats.hit = hitLog.filter((e) =>
        ["hit", "rubber", "scrape"].includes(e),
      ).length;
      stats.breaks = hitLog.filter((e) => e === "break").length;
      stats.physMs = Math.round(performance.now() - timer);
      stats.heights = h.bots.map((bot) => bot.body.translation().y);
      return stats;
    });
    console.log("mechanics and unassisted AI round", JSON.stringify(data));
    assert(
      data.heat >= 30 &&
        data.grip &&
        data.stun &&
        data.spin > 0.96 &&
        data.brake === 0 &&
        data.lift > 2 &&
        data.ice === 1 &&
        data.ammo === 11 &&
        data.brace &&
        data.dodge > 1,
    );
    assert(data.hit > 0 && data.outs > 0 && data.roundClosed);
    assert(data.heights.every((v) => Number.isFinite(v) && v > 0));
    assert.deepEqual(errors, []);
    console.log("PASS");
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await br?.close();
    srv?.close();
  }
})();
