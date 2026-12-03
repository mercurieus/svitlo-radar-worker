const slotDuration = 30 * 60_000;
const states = ['on', 'off', 'maybe'];

export function groupPreviews(snapshot, now) {
  const start = Math.floor(now / slotDuration) * slotDuration;
  const byGroup = new Map(snapshot.groups.map(group => [group.id, new Map()]));
  for (const slot of snapshot.schedule) {
    const time = Date.parse(slot.dateTime);
    if (time >= start) byGroup.get(slot.groupId).set(time, states[slot.availability]);
  }

  return snapshot.groups.map(group => {
    const slots = byGroup.get(group.id);
    const current = slots.get(start) ?? 'unknown';
    let next = null;
    if (current === 'unknown') {
      let earliest = Infinity;
      for (const time of slots.keys()) earliest = Math.min(earliest, time);
      if (Number.isFinite(earliest)) next = { state: slots.get(earliest), at: new Date(earliest).toISOString() };
    } else {
      for (let time = start + slotDuration; slots.has(time); time += slotDuration) {
        const state = slots.get(time);
        if (state !== current) {
          next = { state, at: new Date(time).toISOString() };
          break;
        }
      }
    }
    return { ...group, preview: { current, next } };
  });
}
