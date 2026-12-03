import { describe, it, expect } from 'vitest';
import { GameController } from '../src/game/controller';

describe('запись партии с итогом', () => {
  it('после мата в записи итог, а не «*»', () => {
    let saved = '';
    // белые: f3, g4 — чёрные ставят мат Qh4; ходы чёрных делает «бот»
    const c = new GameController({ needsZoom: () => false, save: (p) => (saved = p) }, undefined, 'w');
    c.applyBotMove({ from: 'f2', to: 'f3' });
    c.applyBotMove({ from: 'e7', to: 'e5' });
    c.applyBotMove({ from: 'g2', to: 'g4' });
    expect(saved).toContain('[Result "*"]');
    c.applyBotMove({ from: 'd8', to: 'h4' });
    expect(saved).toContain('[Result "0-1"]');
    expect(c.game.isCheckmate()).toBe(true);
  });
});
