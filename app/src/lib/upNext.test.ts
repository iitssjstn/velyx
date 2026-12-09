import { describe, expect, it } from 'vitest';
import { countdownFill, countdownGlide, countdownJumped, glideAt, movieEndButtons, nextMinutes, shrunkFrame, skipOffered, upNextButtons } from './upNext';

describe('shrunkFrame', () => {
  it('puts the small picture in the top left, half of a TV screen', () => {
    expect(shrunkFrame(960, 540, true)).toEqual({ left: 38, top: 43, width: 480, height: 270 });
  });
  it('is a bit larger on a phone and keeps the screen shape', () => {
    const f = shrunkFrame(800, 360, false);
    expect(f).toEqual({ left: 32, top: 22, width: 352, height: 158 });
    expect(f.width / f.height).toBeCloseTo(800 / 360, 1);
  });
  it('leaves the right half free for the card on a phone', () => {
    for (const [w, h] of [[800, 360], [915, 412]] as const) {
      const f = shrunkFrame(w, h, false);
      expect(f.left + f.width).toBeLessThan(w * 0.5);
    }
  });
  it('stays left of the TV card (400 wide, 40 from the right)', () => {
    for (const [w, h] of [[960, 540], [1920, 1080]] as const) {
      const f = shrunkFrame(w, h, true);
      expect(f.left + f.width).toBeLessThan(w - (40 + 400) * (w / 960));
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

describe('countdownGlide', () => {
  it('glides to full over the seconds that are left', () => {
    expect(countdownGlide(8)).toEqual({ toValue: 1, duration: 8000 });
    expect(countdownGlide(0)).toEqual({ toValue: 1, duration: 0 });
    expect(countdownGlide(-1)).toEqual({ toValue: 1, duration: 0 });
  });
});

describe('glideAt', () => {
  it('follows the glide in one line, also after a pause', () => {
    expect(glideAt(0, 10000, 0)).toBe(0);
    expect(glideAt(0, 10000, 2500)).toBeCloseTo(0.25);
    expect(glideAt(0.4, 6000, 3000)).toBeCloseTo(0.7);
    expect(glideAt(0.4, 6000, 9000)).toBe(1);
    expect(glideAt(0.4, 0, 0)).toBe(1);
  });
});

describe('countdownJumped', () => {
  it('lets a timer that ticks a little late keep the glide going', () => {
    // 10 s glide, 3 ticks of 1020 ms: countdown 7, 3200 ms in.
    expect(countdownJumped(7, 10000 - 3200)).toBe(false);
    // Just before the next tick.
    expect(countdownJumped(7, 10000 - 4050)).toBe(false);
  });
  it('restarts when the countdown starts over or is set to another number', () => {
    expect(countdownJumped(10, 2000)).toBe(true);
    expect(countdownJumped(3, 8000)).toBe(true);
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

describe('skipOffered', () => {
  it('hides "Skip credits" while the next-episode card shows', () => {
    expect(skipOffered(true, false)).toBe(true);
    expect(skipOffered(true, true)).toBe(false);
    expect(skipOffered(false, false)).toBe(false);
  });
});

describe('the card at the end of a movie', () => {
  it('has Play only with a suggestion, then Watch credits and leave', () => {
    expect(movieEndButtons(true)).toEqual(['next', 'stay', 'leave']);
    expect(movieEndButtons(false)).toEqual(['stay', 'leave']);
  });
});
