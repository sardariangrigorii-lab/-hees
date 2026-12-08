const fs = require("node:fs/promises"),
  path = require("node:path");
module.exports = async function openGame(page, address) {
  page.on("pageerror", (e) => console.error("PAGE", e.stack || e.message));
  const u = new URL(address);
  if (u.protocol === "file:") {
    const html = await fs.readFile(
      path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
    );
    await page.route("http://arena.test/**", (r) =>
      r.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
    );
    const at = "http://arena.test/" + u.search + u.hash;
    const r = await page.goto(at, {
      timeout: 120000,
      waitUntil: "domcontentloaded",
    });
    console.log(
      "load",
      at,
      await page.title(),
      await page.locator("#loading").textContent(),
    );
    return r;
  }
  return page.goto(u.href, { timeout: 100000 });
};
