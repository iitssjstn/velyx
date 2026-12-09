import { describe, expect, it } from 'vitest';
import { nextAirDay } from './nextAir';

// Wednesday 9 December 2026, in the afternoon.
const now = new Date(2026, 11, 9, 15, 30);

describe('nextAirDay', () => {
  it('says today and tomorrow', () => {
    expect(nextAirDay('2026-12-09', 'nl', now)).toBe('vandaag');
    expect(nextAirDay('2026-12-10', 'nl', now)).toBe('morgen');
    expect(nextAirDay('2026-12-10', 'en', now)).toBe('tomorrow');
  });
  it('gives the day within a week, the date further away', () => {
    expect(nextAirDay('2026-12-11', 'nl', now)).toBe('vr 11 dec');
    expect(nextAirDay('2026-12-15', 'en', now)).toBe('Tue 15 Dec');
    expect(nextAirDay('2026-12-16', 'nl', now)).toBe('16 dec');
    expect(nextAirDay('2027-01-14', 'nl', now)).toBe('14 jan');
    expect(nextAirDay('2027-03-01', 'nl', now)).toBe('1 mrt');
    expect(nextAirDay('2027-11-02', 'en', now)).toBe('2 Nov 2027');
  });
  it('says nothing without a date or once it has passed', () => {
    expect(nextAirDay(null, 'nl', now)).toBeNull();
    expect(nextAirDay(undefined, 'nl', now)).toBeNull();
    expect(nextAirDay('', 'nl', now)).toBeNull();
    expect(nextAirDay('soon', 'nl', now)).toBeNull();
    expect(nextAirDay('2026-12-08', 'nl', now)).toBeNull();
  });
});
