// [ТЗ3 TBL-05…08] A table browser plus independent mobile browsers on the real relay.
const { chromium } = require("playwright-core"),
  { spawn } = require("node:child_process"),
  assert = require("node:assert/strict");
const { once } = require("node:events");
(async () => {
  const proc = spawn(process.execPath, ["phone/server.mjs"], {
    cwd: __dirname,
    env: { ...process.env, TABLETOP_PORT: "0", TABLETOP_ADDRESS: "127.0.0.1" },
  });
  let browser;
  proc.stderr.on("data", (s) => process.stderr.write(s));
  try {
    const [msg] = await once(proc.stdout, "data"),
      url = String(msg).match(/https?:\/\/\S+/)[0];
    browser = await chromium.launch({
      executablePath:
        process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
      args: [
        "--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"),
        "--enable-unsafe-swiftshader",
      ],
    });
    const host = await browser.newPage({
        viewport: { width: 1280, height: 840 },
      }),
      errors = [];
    host.on("pageerror", (e) => errors.push(e.message));
    await host.goto(url);
    await host.locator("#start").click();
    await host.waitForFunction(
      () => document.querySelectorAll(".seatQr").length === 6,
    );
    const links = await host
      .locator(".seatQr")
      .evaluateAll((as) => as.map((a) => a.href));
    assert.equal(new Set(links).size, 6);
    const remotes = await Promise.all(
      links.map(async (address, i) => {
        const p = await browser.newPage({
          viewport: { width: 844, height: 390 },
          hasTouch: true,
        });
        p.on("pageerror", (e) => errors.push(e.message));
        await p.goto(address);
        await p.fill("#nameIn", "Пилот " + (i + 1));
        await p.locator("#joinBtn").click();
        await p.locator("#pick.on").waitFor();
        return p;
      }),
    );
    for (let s = 0; s < 6; s++) {
      await remotes[s]
        .locator("#cars .card")
        .nth(s + 6)
        .click();
      await remotes[s].locator("#readyBtn").click();
    }
    await host.waitForFunction(
      () => document.querySelectorAll(".seatQr").length === 0,
    );
    await host.getByText("Начать раунд →").click();
    await remotes[0].locator("#fight.on").waitFor();
    await remotes[0].locator("#viewBtn").click();
    await remotes[0].waitForFunction(() =>
      document.querySelector("#viewBtn").textContent.includes("кабина"),
    );
    await host.waitForFunction(
      () =>
        !document.querySelector("#announce").textContent.includes("Займите"),
    );
    await remotes[1].waitForFunction(
      () => document.querySelector("#parts span")?.style.background,
    );
    await host.waitForFunction(
      () =>
        document.querySelector("#announce").textContent === "Старт!" ||
        document.querySelectorAll(".viewSeat").length === 6,
    );
    const button = await remotes[1].locator("#bT").boundingBox(),
      cdp = await remotes[1].context().newCDPSession(remotes[1]);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: button.x + button.width / 2, y: button.y + button.height / 2 },
      ],
    });
    await remotes[1].waitForFunction(
      () => document.querySelector("#bT .pips .off"),
      null,
      { timeout: 16000 },
    );
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.deepEqual(errors, []);
    console.log(
      "PASS six independent phone joins, picks, view switching, live state and turbo",
    );
  } finally {
    if (browser) await browser.close();
    proc.kill();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
