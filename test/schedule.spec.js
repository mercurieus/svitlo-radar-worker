import { describe, it, expect } from 'vitest';
import { buildDaySlots, currentSchedule, dayKey } from '../public/features/schedule/schedule.js';

describe('Kyiv schedule timeline', () => {
  it('uses the Kyiv calendar date around UTC midnight', () => {
    const now = new Date('2026-11-12T23:30:00Z');
    expect(dayKey(0, now)).toBe('2026-11-13');
    expect(dayKey(1, now)).toBe('2026-11-14');
  });
  it('advances the local date correctly over a daylight-saving transition', () => {
    expect(dayKey(1, new Date('2026-03-28T21:30:00Z'))).toBe('2026-03-29');
  });
  it('maps UTC entries into local slots and leaves absent/invalid states unknown', () => {
    const slots = buildDaySlots('2026-11-13', [
      { dateTime: '2026-11-12T22:00:00Z', availability: 0 },
      { dateTime: '2026-11-12T22:30:00Z', availability: 1 },
      { dateTime: '2026-11-12T23:00:00Z', availability: 2 },
      { dateTime: '2026-11-12T23:30:00Z', availability: 9 },
      { dateTime: '2026-11-11T22:00:00Z', availability: 1 },
    ]);
    expect(slots).toHaveLength(48);
    expect(slots.slice(0,5).map(s=>s.state)).toEqual(['on','off','maybe','unknown','unknown']);
    expect(slots[0].from).toBe('00:00');
    expect(slots.at(-1).to).toBe('24:00');
  });
  it('renders a 23-hour spring day without inventing missing local hours', () => {
    const slots = buildDaySlots('2026-03-29');
    expect(slots).toHaveLength(46);
    expect(slots.some(s=>s.from.startsWith('03:'))).toBe(false);
  });
  it('preserves both occurrences of the repeated autumn hour', () => {
    const slots = buildDaySlots('2026-10-25', [
      { dateTime: '2026-10-25T00:00:00Z', availability: 1 },
      { dateTime: '2026-10-25T01:00:00Z', availability: 0 },
    ]);
    expect(slots).toHaveLength(50);
    const repeated = slots.filter(s=>s.from.startsWith('03:00'));
    expect(repeated.map(s=>s.state)).toEqual(['off','on']);
    expect(repeated[0].from).not.toBe(repeated[1].from);
  });
});

describe('current schedule summary', () => {
  const moments = ['21:00', '21:30', '22:00', '22:30'];
  const slotsFor = states => {
    const entries = moments.map((time, index) => ({
      dateTime: `2026-11-12T${time}:00Z`, availability: states[index],
    }));
    return ['2026-11-12', '2026-11-13'].flatMap(day => buildDaySlots(day, entries));
  };

  it('follows a scheduled outage and restoration across Kyiv midnight', () => {
    const slots = slotsFor([0, 1, 1, 0]);
    const before = currentSchedule(slots, new Date('2026-11-12T21:15:00Z'));
    expect(before).toMatchObject({ power: 'on', next: { from: '23:30' }, end: { from: '00:30' }, minutes: 60 });
    const during = currentSchedule(slots, new Date('2026-11-12T22:05:00Z'));
    expect(during).toMatchObject({ power: 'off', next: { from: '00:30' } });
  });

  it('distinguishes possible power at midnight from the next powered slot', () => {
    const slots = slotsFor([0, 1, 2, 0]);
    expect(currentSchedule(slots, new Date('2026-11-12T21:15:00Z'))).toMatchObject({
      power: 'on', next: { from: '23:30' }, possible: { from: '00:00' }, end: { from: '00:30' },
    });
    expect(currentSchedule(slots, new Date('2026-11-12T21:45:00Z'))).toMatchObject({
      power: 'off', next: { from: '00:30' }, uncertain: true, possible: { from: '00:00' },
    });
  });

  it('shows possible power without claiming a restoration past a missing slot', () => {
    const before = new Date('2026-11-12T21:15:00Z');
    expect(currentSchedule(slotsFor([0, 1, 2, 9]), before)).toMatchObject({
      power: 'on', next: { from: '23:30' }, possible: { from: '00:00' }, end: undefined,
    });
    expect(currentSchedule(slotsFor([0, 1, 9, 0]), before)).toMatchObject({
      power: 'on', next: { from: '23:30' }, end: undefined,
    });
  });

  it('shows possible power before a later outage', () => {
    const before = new Date('2026-11-12T21:15:00Z');
    expect(currentSchedule(slotsFor([0, 2, 1, 0]), before)).toMatchObject({
      power: 'on', next: { state: 'maybe', from: '23:30' },
    });
  });

  it('shows a gap before a later outage without inferring continuous power', () => {
    const before = new Date('2026-11-12T21:15:00Z');
    expect(currentSchedule(slotsFor([0, 9, 1, 0]), before)).toMatchObject({
      power: 'on', next: { state: 'unknown', from: '23:30' },
    });
  });

  it('finds the next known powered slot during a possible power', () => {
    const now = new Date('2026-11-12T21:15:00Z');
    expect(currentSchedule(slotsFor([2, 9, 1, 0]), now)).toMatchObject({ power: 'maybe', next: { from: '00:30' } });
    expect(currentSchedule(slotsFor([2, 2, 1, 9]), now)).toEqual({ power: 'maybe' });
  });
});
