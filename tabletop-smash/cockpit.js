// [ТЗ3 BUG-11] The phone and the table use the same normalized telemetry.
import { GAME_CONFIG } from "./studio-drive.js";
export function telemetry(bot, heat) {
  const groups = [[], [], [], [], [], []];
  for (const p of bot.m.parts) {
    const type = p.userData.kind;
    const i =
      type === "wheel"
        ? p.position.x < 0
          ? 2
          : 3
        : type === "tool" || type === "rotor"
          ? 4
          : type === "armor"
            ? p.position.z > 0.15
              ? 0
              : p.position.x < 0
                ? 1
                : 5
            : 5;
    groups[i].push(p);
  }
  const hp = groups.map((parts) =>
    parts.length
      ? Math.round(
          (100 *
            parts.reduce(
              (sum, p) =>
                sum +
                (p.parent === bot.m.g
                  ? Math.max(0, p.userData.hp) / p.userData.capacity
                  : 0),
              0,
            )) /
            parts.length,
        )
      : 100,
  );
  const position = bot.body.translation();
  const res =
    bot.id === 2
      ? bot.fuel / 15
      : bot.id === 5
        ? bot.horns / 12
        : bot.id === 8
          ? (bot.rounds ?? 20) / 20
          : [4, 6, 7, 10].includes(bot.id)
            ? Math.abs(bot.spin)
            : bot.id === 11
              ? Math.max(0, (bot.arm + 0.32) / 0.87)
              : 1;
  return {
    hp,
    heat: Math.round(bot.heat),
    turbo: bot.turbo,
    cdA: Math.min(
      1,
      bot.weapon /
        [0.9, 0.9, 1, 3, 1, 2.5, 0.24, 0.14, 0.62, 1, 0.24, 1][bot.id],
    ),
    cdB: bot.skill / GAME_CONFIG.skillSeconds[bot.id],
    res: Math.min(1, res),
    flip: bot.flipped ? Math.max(0, 3 - bot.flipped) : 0,
    edge: Math.hypot(position.x, position.z) > heat.r - 0.9,
  };
}
export function instruments(el, b, t) {
  const [a, k] = el.querySelectorAll(".dial");
  for (const [dial, value, name] of [
    [a, t.cdA, b.stats.weapon],
    [k, t.cdB, b.stats.skill],
  ]) {
    dial.style.setProperty("--cd", 100 * Math.min(1, value) + "%");
    dial.title = name;
  }
  el.querySelector(".fuel i").style.width = t.res * 100 + "%";
  el.querySelector(".heat i").style.width = t.heat + "%";
  [...el.querySelectorAll(".boosts i")].forEach((p, i) =>
    p.classList.toggle("used", i >= t.turbo),
  );
  [...el.querySelectorAll(".zones i")].forEach((p, i) => {
    p.style.background =
      t.hp[i] < 1
        ? "#333"
        : t.hp[i] < 40
          ? "#e76841"
          : t.hp[i] < 75
            ? "#d5a656"
            : "#a8b7a0";
    p.title = t.hp[i] + "%";
  });
}
