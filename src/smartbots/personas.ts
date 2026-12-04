// Восемь персонажей (ТЗ, раздел 5). Уровень задаёт силу, персонаж — характер.
export type Feature =
  | 'check' | 'capture' | 'king_zone' | 'trade' | 'sacrifice' | 'pawn_storm'
  | 'develop' | 'castle' | 'quiet' | 'trap' | 'simplify';

export type LineEvent = 'start' | 'check' | 'sacrifice' | 'playerBlunder' | 'resign' | 'botWins' | 'botLoses' | 'draw';

export interface Persona {
  id: string;
  name: string;
  /** Одна фраза о том, чего ждать (карточка соперника). */
  tagline: string;
  weights: Partial<Record<Feature, number>>;
  sacToleranceCp: number;
  temperatureMul: number;
  /** Множитель температуры в первые 10 ходов (Хаос). */
  openingTemperatureMul?: number;
  /** Строки дебютной книги: ходы в UCI через пробел от начальной позиции. */
  book: string[];
  /** Ничья: never — не предлагает и не принимает; accept — принимает при ±30 после 40 хода; offer — сам предлагает при ±50. */
  drawPolicy: 'never' | 'accept' | 'offer';
  /** Сдача: never или standard (по правилам уровня). */
  resignPolicy: 'never' | 'standard';
  thinkMul: number;
  /** Скорость в атаке/при шахах (Тигра). */
  attackThinkMul?: number;
  /** В эндшпиле предохранитель строже (Бабушка Ладья). */
  endgameGuardMul?: number;
  lines: Partial<Record<LineEvent, string[]>>;
}

export const PERSONAS: Persona[] = [
  {
    id: 'tigra', name: 'Тигра',
    tagline: 'Атакует короля и любит жертвы. Перед ходом проверьте, что под боем.',
    weights: { check: 0.6, king_zone: 0.5, sacrifice: 0.8, trade: -0.4, pawn_storm: 0.3 },
    sacToleranceCp: 150, temperatureMul: 1.0,
    book: [
      'e2e4 e7e5 f2f4 e5f4 g1f3 g7g5', 'e2e4 e7e5 f2f4 d7d5 e4d5',
      'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 b2b4 c5b4 c2c3 b4a5 d2d4',
      'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 g7g6',
      'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6',
    ],
    drawPolicy: 'never', resignPolicy: 'never', thinkMul: 0.9, attackThinkMul: 0.7,
    lines: {
      start: ['Ррр! Готовься защищать короля.', 'Сегодня будет жарко.'],
      check: ['Шах! Куда побежишь?', 'Король, выходи!'],
      sacrifice: ['Забирай, если не боишься.', 'Фигура? Мне нужен твой король.'],
      playerBlunder: ['О, это мне подарок?'],
      botWins: ['Атака победила!'], botLoses: ['Хорошо защищался. Реванш?'], draw: ['Ничья? Не люблю ничьи…'],
    },
  },
  {
    id: 'professor', name: 'Профессор Пешкин',
    tagline: 'Спокойная позиционная игра. Хороший соперник, чтобы учиться плану.',
    weights: { quiet: 0.3, develop: 0.3, castle: 0.3, sacrifice: -1.0 },
    sacToleranceCp: 0, temperatureMul: 1.0,
    book: [
      'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7', 'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5',
      'c2c4 e7e5 b1c3 g8f6 g2g3', 'd2d4 g8f6 c2c4 e7e6 g1f3 d7d5', 'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6',
    ],
    drawPolicy: 'accept', resignPolicy: 'standard', thinkMul: 1.15,
    lines: {
      start: ['Начнём с хорошего дебюта.', 'Помните: сначала развитие.'],
      playerBlunder: ['Хм, а что с защитой этой фигуры?'],
      botWins: ['Позиционная игра — это терпение.'], botLoses: ['Превосходно сыграно, коллега.'], draw: ['Справедливый итог.'],
      resign: ['Признаю. Позиция безнадёжна.'],
    },
  },
  {
    id: 'beton', name: 'Бетон',
    tagline: 'Защищается и меняет фигуры. Чтобы выиграть, нужен план.',
    weights: { trade: 0.5, simplify: 0.5, sacrifice: -2.0, pawn_storm: -0.5, castle: 0.4 },
    sacToleranceCp: 0, temperatureMul: 0.9,
    book: [
      'd2d4 d7d5 c1f4 g8f6 e2e3 e7e6 g1f3 c7c5 c2c3', 'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6',
      'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6', 'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4',
    ],
    drawPolicy: 'offer', resignPolicy: 'standard', thinkMul: 1.3,
    lines: {
      start: ['Ну, попробуй пробить.'], playerBlunder: ['Спасибо, возьму.'],
      botWins: ['Крепость устояла.'], botLoses: ['Пробил… уважаю.'], draw: ['Ничья — тоже результат.'],
      resign: ['Сдаюсь.'],
    },
  },
  {
    id: 'trickster', name: 'Хитрюга',
    tagline: 'Ставит ловушки. Если фигура «висит» — подумайте, почему.',
    weights: { trap: 1.2, quiet: 0.1 },
    sacToleranceCp: 50, temperatureMul: 1.0,
    book: [
      'e2e4 e7e5 g1f3 d7d6 f1c4 c8g4 b1c3 g7g6 f3e5', 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6',
      'e2e4 e7e5 g1f3 d7d5', 'd2d4 e7e5', 'e2e4 e7e5 g1f3 b8c6 f1c4 c6d4',
    ],
    drawPolicy: 'accept', resignPolicy: 'standard', thinkMul: 1.0,
    lines: {
      start: ['Хи-хи. Играем?'], playerBlunder: ['Попался!'], sacrifice: ['Ой, кажется, я что-то забыл…'],
      botWins: ['Хитрость — тоже шахматы.'], botLoses: ['Ничего себе, ты всё видишь!'], draw: ['Ладно, ничья.'],
      resign: ['Не сработало… сдаюсь.'],
    },
  },
  {
    id: 'turbo', name: 'Турбо',
    tagline: 'Ходит очень быстро и рискует. Не спешите вслед за ним.',
    weights: { check: 0.3, capture: 0.3 },
    sacToleranceCp: 80, temperatureMul: 1.2,
    book: ['e2e4 e7e5 g1f3 b8c6 f1c4 f8c5', 'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4', 'e2e4 d7d5 e4d5 d8d5', 'd2d4 d7d5 e2e4'],
    drawPolicy: 'never', resignPolicy: 'never', thinkMul: 0.25,
    lines: {
      start: ['Погнали!'], check: ['Шах! Быстрее!'], playerBlunder: ['Вжух!'],
      botWins: ['Скорость решает!'], botLoses: ['Слишком быстро бегал…'], draw: ['Ничья. Ещё разок?'],
    },
  },
  {
    id: 'babushka', name: 'Бабушка Ладья',
    tagline: 'Тянет в эндшпиль и никогда не сдаётся. Доигрывайте до конца.',
    weights: { simplify: 0.6, trade: 0.4 },
    sacToleranceCp: 0, temperatureMul: 0.95,
    book: [
      'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5c6 d7c6 e1g1', 'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4',
      'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c4d5 e6d5',
    ],
    drawPolicy: 'never', resignPolicy: 'never', thinkMul: 1.3, endgameGuardMul: 0.5,
    lines: {
      start: ['Садись, внучек, сыграем.'], playerBlunder: ['Ох, не торопись, милый.'],
      botWins: ['Эндшпиль — дело стариков.'], botLoses: ['Молодец! Пирожок заслужил.'], draw: ['Ну, ничья так ничья.'],
    },
  },
  {
    id: 'chaos', name: 'Хаос',
    tagline: 'Странные дебюты и сюрпризы. Думайте сами, теория не поможет.',
    weights: { pawn_storm: 0.2 },
    sacToleranceCp: 100, temperatureMul: 1.0, openingTemperatureMul: 1.6,
    book: ['b2b4', 'g2g4', 'a2a3 e7e5 h2h3', 'e2e4 g7g5', 'd2d4 b7b5', 'e2e4 a7a6 d2d4 h7h6'],
    drawPolicy: 'accept', resignPolicy: 'standard', thinkMul: 1.0,
    lines: {
      start: ['А давай по-другому!'], playerBlunder: ['Хаос побеждает!'],
      botWins: ['Порядок переоценён.'], botLoses: ['Даже хаос не помог.'], draw: ['Хаотичная ничья.'],
      resign: ['Ладно, сдаюсь.'],
    },
  },
  {
    id: 'mirror', name: 'Зеркало',
    tagline: 'Играет в вашем стиле и вашими дебютами. Сыграйте сами с собой.',
    weights: {}, // подбираются по партиям игрока (mirror.ts)
    sacToleranceCp: 80, temperatureMul: 1.0,
    book: [], // берётся из ваших дебютов
    drawPolicy: 'accept', resignPolicy: 'standard', thinkMul: 1.0,
    lines: {
      start: ['Узнаёшь себя?'], botWins: ['Ты сам себя обыграл!'], botLoses: ['Ты сильнее себя вчерашнего.'], draw: ['Ничья с самим собой.'],
    },
  },
];

export function personaById(id: string): Persona {
  return PERSONAS.find((p) => p.id === id) ?? PERSONAS[1];
}

export function pickLine(p: Persona, ev: LineEvent, rnd: () => number): string | null {
  const arr = p.lines[ev];
  if (!arr || arr.length === 0) return null;
  return arr[Math.floor(rnd() * arr.length)];
}
