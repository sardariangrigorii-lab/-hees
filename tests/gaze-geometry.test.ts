import { describe, expect, it } from 'vitest';
import { directGeometry } from '../src/game/layout';

describe('direct gaze selection and accuracy-test geometry', () => {
  for (const [w,h] of [[320,568],[390,844],[768,1024],[600,600],[568,320],[1366,768],[1920,1080]]) {
    it(`keeps board and controls separate and visible at ${w}×${h}`, () => {
      const g = directGeometry(w, h);
      expect(g.S % 8).toBe(0);
      expect(g.cell).toBeGreaterThanOrEqual(32);
      for (const [x,y,width,height] of [
        [g.boardX,g.boardY,g.S,g.S], [g.panelX,g.panelY,g.panelW,g.panelH]
      ]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x+width).toBeLessThanOrEqual(w);
        expect(y+height).toBeLessThanOrEqual(h);
      }
      if (h >= w) {
        expect(g.panelY).toBeGreaterThan(g.boardY + g.S);
        expect(g.panelH).toBeGreaterThanOrEqual(200);
      } else {
        expect(g.panelX).toBeGreaterThan(g.boardX + g.S);
        expect(g.panelY).toBe(g.boardY);
      }
    });
  }
});
