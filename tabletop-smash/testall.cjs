const { spawnSync } = require("node:child_process");
for (const t of [
  "check.cjs",
  "physicscheck.cjs",
  "camera-check.cjs",
  "impact-check.cjs",
  "contact-check.cjs",
  "freewheel-check.cjs",
  "rhino-check.cjs",
  "overrun-check.cjs",
  "ring-check.cjs",
  "damage-drive-check.cjs",
  "studio-check.cjs",
  "phone-check.cjs",
]) {
  const run = spawnSync(
    process.execPath,
    [require("node:path").join(__dirname, t)],
    { stdio: "inherit" },
  );
  if (run.status !== 0) process.exit(run.status || 1);
}
