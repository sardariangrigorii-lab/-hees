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
      errors = [],
      external = [];
    srv = http.createServer((req, res) => {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(input);
    });
    await new Promise((ok, fail) => {
      srv.on("error", fail);
      srv.listen(0, "127.0.0.1", ok);
    });
    br = await chromium.launch({
      executablePath:
        process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
      args: [
        "--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"),
        "--enable-unsafe-swiftshader",
        "--disable-dev-shm-usage",
      ],
    });
    const pg = await br.newPage({
      viewport: { width: 1260, height: 840 },
      deviceScaleFactor: 1,
      hasTouch: true,
    });
    pg.on("pageerror", (e) => {
      errors.push(e.message);
      console.error("PAGE", e.message);
    });
    pg.on("console", (m) => {
      if (m.type() === "error")
        console.error("CONSOLE", m.text().slice(0, 250));
    });
    pg.on("request", (req) => {
      if (
        /^https?:/.test(req.url()) &&
        !req.url().startsWith("http://127.0.0.1:")
      )
        external.push(req.url());
    });
    pg.setDefaultTimeout(120000);
    await pg.goto("http://127.0.0.1:" + srv.address().port + "/#qa");
    await pg.waitForFunction(() => window.tableTest?.phase === "garage");
    if (process.env.TABLETOP_QA_SCALE)
      await pg.evaluate(
        (value) => tableTest.renderer.setPixelRatio(value),
        Number(process.env.TABLETOP_QA_SCALE),
      );
    await pg.screenshot({ path: path.join(captures, "garage.png") });
    console.log("garage ready");
    for (const card of await pg.locator(".card").all()) await card.click();
    await pg.locator(".card").first().click();
    await pg.locator("#angle").click();
    await pg.screenshot({ path: path.join(captures, "side.png") });
    await pg.locator("#start").click();
    await pg.waitForFunction(() => window.tableTest.phase === "grid");
    assert(
      await pg.evaluate(() =>
        tableTest.heat.bots.every(
          (b) => b.body.translation().y > 0.13 && b.body.translation().y < 0.65,
        ),
      ),
    );
    await pg.locator(".seat .join:not(.pick)").nth(1).click();
    await pg.locator(".seat .join:not(.pick)").nth(1).click();
    assert.equal(await pg.locator(".pad").count(), 2);
    await pg.getByText("Начать раунд →").click();
    await pg.waitForFunction(() => window.tableTest.phase === "live");
    // Turbo requires a grounded wheel. At the start every chassis drops onto the floor.
    await pg.waitForFunction(() =>
      [1, 2].every((s) => tableTest.heat.bots[s].tireSupports.size > 0),
    );
    const points = await pg.evaluate(() => {
      const pos = (el, dx) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width * (0.5 + dx), y: r.y + r.height * 0.5 };
      };
      const seats = [...document.querySelectorAll(".seat")].filter((s) =>
        s.querySelector(".pad"),
      );
      return [
        pos(seats[0].querySelector(".pad"), 0.32),
        pos(
          [...seats[0].querySelectorAll("button")].find(
            (x) => x.textContent === "T",
          ),
          0,
        ),
        pos(seats[1].querySelector(".pad"), 0.3),
      ];
    });
    const touch = await pg.context().newCDPSession(pg);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: points.map((p, id) => ({ ...p, id: id + 1 })),
    });
    await pg.waitForFunction(
      () =>
        tableTest.heat.bots[1].drive > 0.3 &&
        tableTest.heat.bots[2].drive > 0.3 &&
        tableTest.heat.bots[1].turbo === 2,
    );
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    const [cast] = await Promise.all([
      pg.waitForEvent("popup"),
      pg.locator("#cast").click(),
    ]);
    await cast.waitForSelector("canvas");
    await cast.waitForFunction(
      () => document.querySelector("strong")?.textContent.length > 0,
    );
    await cast.screenshot({ path: path.join(captures, "broadcast.png") });
    await cast.close();
    await pg.bringToFront();
    if ((await pg.evaluate(() => tableTest.phase)) === "pause")
      await pg.getByRole("button", { name: "Продолжить" }).click();
    await pg.keyboard.down("w");
    await pg.waitForTimeout(600);
    await pg.keyboard.up("w");
    await pg.screenshot({ path: path.join(captures, "arena.png") });
    await pg.locator("#pause").click();
    assert.equal(await pg.evaluate(() => tableTest.phase), "pause");
    await pg.getByRole("button", { name: "Продолжить" }).click();
    const data = await pg.evaluate(() => {
      const h = tableTest.heat,
        info = {};
      info.ids = h.bots.map((b) => b.id);
      info.defaultHeights = h.bots.map((b) => b.body.translation().y);
      let b = h.bots[0],
        p = b.body.translation();
      let panel = b.m.parts.find((p) => p.parent === b.m.g);
      const before = h.pieces.length;
      info.full = b.m.parts.filter((x) => x.parent === b.m.g).length;
      h.breakPart(b, panel.getWorldPosition(b.rig.position.clone()), 200);
      const broken = h.pieces.slice(before);
      info.pieces = broken.filter((piece) => !piece.anchor).length;
      info.trim = broken.filter((piece) => piece.anchor).length;
      for (let i = 0; i < 8; i++) h.step(h.bots.map(() => ({})));
      info.pieceY = broken.find((piece) => !piece.anchor).body.translation().y;
      for (let i = 1; i < h.bots.length; i++) {
        const o = h.bots[i];
        o.body.setTranslation({ x: h.r + 0.12, y: 0.27, z: i * 0.15 }, true);
        o.body.setLinvel({ x: 2, y: 0, z: 0 }, true);
      }
      h.step(h.bots.map(() => ({})));
      info.outs = h.outs.length;
      info.closed = h.closed;
      return info;
    });
    console.log("six-place test", JSON.stringify(data));
    assert.equal(data.pieces, 1);
    assert.equal(data.outs, 5);
    assert(data.closed);
    assert(data.defaultHeights.every((x) => Number.isFinite(x) && x > 0));
    await pg.waitForFunction(() => tableTest.phase === "result");
    await pg.screenshot({ path: path.join(captures, "score.png") });
    assert(
      await pg.evaluate(() =>
        tableTest.heat.bots.every((b) => b.body.translation().y > 0),
      ),
    );
    await pg.getByRole("button", { name: "Повтор", exact: true }).click();
    await pg.waitForFunction(
      () => tableTest.phase === "replay" || tableTest.phase === "result",
    );
    await pg.waitForFunction(() => tableTest.phase === "result");
    await pg.getByRole("button", { name: "Следующий раунд" }).click();
    await pg.waitForFunction(() => tableTest.phase === "live");
    assert.equal(await pg.evaluate(() => tableTest.heat.pieces.length), 0);
    await pg.locator("#pause").click();
    await pg.getByRole("button", { name: "В ангар" }).click();
    await pg.locator("#mode").selectOption("0");
    await pg.locator("#start").click();
    await pg.getByText("Начать раунд →").click();
    await pg.waitForFunction(() => tableTest.phase === "live");
    const duel = await pg.evaluate(() => {
      const h = tableTest.heat,
        ctl = [{}, {}],
        b = h.bots[0];
      for (let i = 0; i < 40; i++) h.step([{ boost: true }, {}]);
      const charges = b.turbo;
      for (let i = 0; i < 2; i++) {
        h.bots[i].body.setTranslation(
          { x: (i ? -1 : 1) * (h.r - 0.015), y: 0.21, z: 0 },
          true,
        );
        h.bots[i].body.setLinvel({ x: i ? -4 : 4, y: 0, z: 0 }, true);
      }
      h.step(ctl);
      return { charges, outs: h.outs.length, closed: h.closed };
    });
    console.log("duel simultaneous", duel);
    assert.equal(duel.charges, 2);
    assert.equal(duel.outs, 2);
    assert(duel.closed);
    await pg.waitForFunction(() => tableTest.phase === "result");
    assert.equal(await pg.locator("#modalTitle").textContent(), "Переигровка");
    for (const mode of [1, 2]) {
      await pg.getByRole("button", { name: "В ангар" }).click();
      await pg.locator("#mode").selectOption(String(mode));
      await pg.locator("#start").click();
      await pg.getByText("Начать раунд →").click();
      await pg.waitForFunction(() => tableTest.phase === "live");
      const team = await pg.evaluate(() => {
        const h = tableTest.heat;
        for (const b of h.bots.filter((b) => b.team === 1))
          b.body.setTranslation({ x: h.r + 0.24, y: 0.23, z: b.s * 0.2 }, true);
        h.step(h.bots.map(() => ({})));
        return { n: h.count, out: h.outs.length, closed: h.closed };
      });
      assert.equal(team.n, mode === 1 ? 4 : 6);
      assert.equal(team.out, team.n / 2);
      assert(team.closed);
      await pg.waitForFunction(() => tableTest.phase === "result");
      assert.match(await pg.locator("#modalTitle").textContent(), /Янтарь/);
    }
    assert.equal(external.length, 0);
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
