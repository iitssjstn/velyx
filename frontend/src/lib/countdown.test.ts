import { describe, expect, it } from 'vitest';
import { countdownJumped, countdownPercent, glideAt, glideMs } from './countdown';

describe('countdown fill', () => {
  it('starts where the countdown is and glides over the seconds that are left', () => {
    expect(countdownPercent(7, 10)).toBeCloseTo(30);
    expect(countdownPercent(-1, 10)).toBe(100);
    expect(glideMs(7)).toBe(7000);
    expect(glideMs(-2)).toBe(0);
  });
  it('knows where the glide is, for a pause', () => {
    expect(glideAt(30, 7000, 3500)).toBeCloseTo(65);
    expect(glideAt(30, 7000, 9000)).toBe(100);
    expect(glideAt(30, 0, 0)).toBe(100);
  });
  it('keeps going when the timer ticks a little late, starts again when the countdown jumps', () => {
    expect(countdownJumped(7, 10000 - 3200)).toBe(false);
    expect(countdownJumped(7, 10000 - 4050)).toBe(false);
    expect(countdownJumped(10, 2000)).toBe(true);
    expect(countdownJumped(3, 8000)).toBe(true);
  });
});
