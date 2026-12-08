const fs = require("node:fs/promises"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process"),
  { chromium } = require("playwright-core");
(async () => {
  const url = new URL(
    process.argv[2] ||
      require("node:url").pathToFileURL(
        path.join(__dirname, "dist/Tabletop-Smash-Arena.html"),
      ),
  );
  url.hash = "qa";
  const out =
    process.argv[3] || path.join(__dirname, "test-results", "stack.mp4");
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "ts-review-"));
  const fps = 24,
    n = 76;
  const br = await chromium.launch({
    executablePath: process.env.TABLETOP_CHROMIUM || chromium.executablePath(),
    args: [
      "--use-angle=" + (process.env.TABLETOP_ANGLE || "swiftshader"),
      "--enable-unsafe-swiftshader",
    ],
  });
  try {
    const pg = await br.newPage({ viewport: { width: 832, height: 520 } });
    const errors = [];
    pg.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    pg.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await pg.addInitScript(() => {
      window.take = 0;
      window.AudioContext = class extends OfflineAudioContext {
        constructor() {
          super(2, 48000 * 5, 48000);
          window.mix = this;
        }
        get currentTime() {
          return window.take;
        }
        resume() {
          return Promise.resolve();
        }
      };
    });
    await require("./test-page.cjs")(pg, url.href);
    await pg.waitForFunction(() => window.tableTest?.phase === "garage", null, {
      timeout: 150000,
      polling: 150,
    });
    await pg.evaluate(() => {
      tableTest.freezeFrame();
      tableTest.renderer.setPixelRatio(0.35);
      document.querySelector("#mode").value = "0";
      document.querySelector("#start").click();
      for (const seat of [1, 1, 1, 0])
        document.querySelectorAll(".pick")[seat].click();
    });
    assert.deepEqual(
      await pg.evaluate(() => tableTest.heat.bots.map((b) => b.id)),
      [1, 4],
    );
    await pg.getByText("Начать раунд →").click();
    await pg.evaluate(() => {
      const t = tableTest;
      t.advanceFrames(33, 100);
      const h = t.heat,
        [a, b] = h.bots;
      h.ai = () => ({});
      const park = (o, x, y, z) => {
        o.body.setTranslation({ x, y, z }, true);
        o.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        o.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        o.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
        h.sync(o);
      };
      park(b, 0, 0.21, 0);
      park(a, 0, 0.21, -2.4);
      for (let i = 0; i < 32; i++) h.step([{}, {}]);
      park(a, 0.025, 1.08, 0.23);
      for (let i = 0; i < 33; i++) h.step([{}, {}]);
      t.advanceFrames(1, 0);
      t.renderer.setPixelRatio(1);
      window.sideCamera = t.camera.clone();
      sideCamera.fov = 39;
      sideCamera.updateProjectionMatrix();
      window.reviewData = { rub: 0, loaded: 0, passed: false, rotation: 0 };
      const original = h.fx;
      h.fx = (k, ...args) => {
        if (k === "tire-metal") reviewData.rub++;
        original(k, ...args);
      };
    });
    await pg.keyboard.down("ArrowUp");
    for (let i = 0; i < n; i++) {
      if (i === 17) await pg.keyboard.up("ArrowUp");
      const data = await pg.evaluate(
        ([i, fps]) => {
          window.take = 1 + i / fps;
          const t = tableTest;
          t.advanceFrames(1, 1000 / fps);
          const h = t.heat,
            [a, b] = h.bots;
          const p = a.body.translation(),
            q = b.body.translation();
          if (
            [...a.tireSupports.values()].some(
              (s) => s.bot === b && s.load > 0.001,
            )
          )
            reviewData.loaded++;
          if (
            reviewData.loaded &&
            Math.hypot(p.x - q.x, p.z - q.z) > 1.23 &&
            p.y < 0.34
          )
            reviewData.passed = true;
          reviewData.rotation += Math.abs(a.body.angvel().y) / fps;
          const x = 0.65 * p.x + 0.35 * q.x;
          const z = 0.65 * p.z + 0.35 * q.z;
          sideCamera.position.set(x + 3.25, 1.65, z + 1.45);
          sideCamera.lookAt(x, 0.42, z);
          t.renderer.render(h.scene, sideCamera);
          return t.renderer.domElement
            .toDataURL("image/jpeg", 0.9)
            .split(",")[1];
        },
        [i, fps],
      );
      await fs.writeFile(
        path.join(folder, String(i).padStart(3, "0") + ".jpg"),
        Buffer.from(data, "base64"),
      );
    }
    await pg.keyboard.up("ArrowUp");
    const sound = await pg.evaluate(async () => {
      const rendered = await mix.startRendering(),
        l = rendered.getChannelData(0),
        r = rendered.getChannelData(1),
        inter = new Int16Array(l.length * 2);
      let energy = 0;
      for (let i = 0; i < l.length; i++) {
        inter[i * 2] = Math.max(-1, Math.min(1, l[i])) * 32767;
        inter[i * 2 + 1] = Math.max(-1, Math.min(1, r[i])) * 32767;
        if (i > 55000 && i < 170000) energy += l[i] * l[i];
      }
      const bytes = new Uint8Array(inter.buffer);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 16000)
        binary += String.fromCharCode(...bytes.subarray(i, i + 16000));
      return {
        pcm: btoa(binary),
        rms: Math.sqrt(energy / 115000),
        stats: reviewData,
      };
    });
    const pcm = path.join(folder, "audio.raw");
    await fs.writeFile(pcm, Buffer.from(sound.pcm, "base64"));
    console.log(
      "Published replay",
      JSON.stringify({ stats: sound.stats, rms: sound.rms, errors }),
    );
    assert.deepEqual(errors, []);
    assert(
      sound.stats.passed &&
        sound.stats.rub > 0 &&
        sound.rms > 0.0005 &&
        sound.stats.rotation < 2 * Math.PI,
    );
    const enc = spawnSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-framerate",
        String(fps),
        "-i",
        path.join(folder, "%03d.jpg"),
        "-f",
        "s16le",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-ss",
        "1",
        "-i",
        pcm,
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "144k",
        "-shortest",
        "-movflags",
        "+faststart",
        out,
      ],
      { stdio: "inherit" },
    );
    assert.equal(enc.status, 0);
    console.log(out);
  } finally {
    await br.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
