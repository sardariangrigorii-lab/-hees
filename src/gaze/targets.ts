// Правила для целей со светом по рамке: скорость огонька, общий период, осторожные команды.
// Вынесено из main.ts, чтобы проверять тестами: эти правила игрок проверил живым взглядом.

/** Самая большая скорость огонька, px/с. Быстрее не бывает ни на одном блоке. */
export const MAX_LIGHT_SPEED = 200;

/** Путь света по рамке блока (inset — отступ от края) при скорости speed px/с. */
export function framePathAt(r: { width: number; height: number }, inset: number, speed: number) {
  const hw = Math.max(10, r.width / 2 - inset), hh = Math.max(10, r.height / 2 - inset);
  return { hw, hh, periodMs: ((4 * (hw + hh)) / speed) * 1000 };
}

/**
 * Один период на все цели экрана. Берётся самый долгий: тогда ни на одном блоке свет не едет
 * быстрее выбранной скорости (на маленьких блоках он просто медленнее).
 */
export function sharedPeriod(periods: number[]): number {
  return Math.max(...periods);
}

/** Скорость света на рамке при заданном периоде, px/с. */
export function lightSpeed(f: { hw: number; hh: number }, periodMs: number): number {
  return (4 * (f.hw + f.hh) * 1000) / periodMs;
}

/**
 * Команды, которые нельзя выбрать случайно: взгляд должен быть у самой кнопки, удержание дольше.
 * Всё, что стирает партию, меняет цвет или запускает настройку заново.
 */
export const CAREFUL_IDS = new Set(['back', 'confirm', 'undo', 'new', 'new-yes', 'color', 'level-up', 'recal', 'tune']);

/** Команды «назад»: после них ложный выбор не считается (игрок передумал, а не ошибся). */
export const NAV_IDS = new Set(['back', 'undo', 'pause', 'resume', 'other', 'more', 'menu-main', 'go']);

/** Сколько целей со светом может быть на одном экране. */
export const MAX_TARGETS = 3;
