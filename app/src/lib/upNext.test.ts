import { describe, expect, it } from 'vitest';
import { countdownFill, nextMinutes, shrunkFrame, upNextButtons } from './upNext';

describe('shrunkFrame', () => {
  it('puts the small picture in the top left, about a third of a TV screen', () => {
    expect(shrunkFrame(960, 540, true)).toEqual({ left: 38, top: 43, width: 365, height: 205 });
  });
  it('is a bit larger on a phone and keeps the screen shape', () => {
    const f = shrunkFrame(800, 360, false);
    expect(f).toEqual({ left: 32, top: 22, width: 352, height: 158 });
    expect(f.width / f.height).toBeCloseTo(800 / 360, 1);
  });
  it('leaves the right half free for the card', () => {
    for (const [w, h, tv] of [[960, 540, true], [1920, 1080, true], [800, 360, false], [915, 412, false]] as const) {
      const f = shrunkFrame(w, h, tv);
      expect(f.left + f.width).toBeLessThan(w * 0.5);
    }
  });
});

describe('nextMinutes', () => {
  it('takes the runtime from the metadata, else the file', () => {
    expect(nextMinutes({ seasonNumber: 1, episodeNumber: 5, title: null, runtime: 48, durationSec: 3000 })).toBe(48);
    expect(nextMinutes({ seasonNumber: 1, episodeNumber: 5, title: null, runtime: null, durationSec: 2890 })).toBe(48);
    expect(nextMinutes({ seasonNumber: 1, episodeNumber: 5, title: null })).toBeNull();
  });
});

describe('countdownFill', () => {
  it('fills the button while the countdown runs', () => {
    expect(countdownFill(10, 10)).toBe(0);
    expect(countdownFill(5, 10)).toBe(0.5);
    expect(countdownFill(0, 10)).toBe(1);
    expect(countdownFill(-2, 10)).toBe(1);
  });
  it('stays empty when nothing starts on its own', () => {
    expect(countdownFill(null, 10)).toBe(0);
  });
});

describe('upNextButtons', () => {
  it('has Watch credits only before the end, and Episodes when the show is known', () => {
    expect(upNextButtons(false, true)).toEqual(['next', 'stay', 'episodes']);
    expect(upNextButtons(true, true)).toEqual(['next', 'episodes']);
    expect(upNextButtons(false, false)).toEqual(['next', 'stay']);
    expect(upNextButtons(true, false)).toEqual(['next']);
  });
});
