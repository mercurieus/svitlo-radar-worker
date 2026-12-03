import { describe, expect, it } from 'vitest';
import { createLunarCalculator, lunarDiscPath } from '../public/features/sky/lunar.js';

describe('lunar illustration', () => {
  function calculate(altitude, azimuth) {
    const astronomy = {
      Observer: class {},
      Equator: body => ({ ra: body, dec: 0 }),
      Horizon: (_time, _city, body) => body === 'Moon'
        ? { altitude, azimuth }
        : { altitude: 0, azimuth: 180 },
      Illumination: () => ({ phase_fraction: .25 }),
    };
    return createLunarCalculator(astronomy)(new Date('2026-12-20T19:00:00Z'));
  }

  it('places the Moon from east to west and hides it below the horizon', () => {
    const east = calculate(15, 90);
    const south = calculate(60, 180);
    const west = calculate(15, 270);
    expect(east.x).toBeLessThan(south.x);
    expect(south.x).toBeLessThan(west.x);
    expect(south.y).toBeLessThan(east.y);
    expect(calculate(-1, 270).opacity).toBe(0);
    expect(calculate(3, 270).opacity).toBe(.5);
    expect(south.illuminated).toBe(.25);
  });

  it('switches the terminator from a crescent through a quarter to gibbous', () => {
    expect(lunarDiscPath(0)).toBe('');
    expect(lunarDiscPath(.25)).toContain('A4 8 0 0 0 30 22Z');
    expect(lunarDiscPath(.5)).toContain('A0 8');
    expect(lunarDiscPath(.75)).toContain('A4 8 0 0 1 30 22Z');
  });
});
