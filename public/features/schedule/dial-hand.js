const sweepDuration = 1700;

export function createDialHand(needle) {
  const reducedMotion = needle.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
  const rotate = angle => ({ transform: `rotate(${angle}deg)` });
  let motion;
  let firstUpdate = true;
  let sweeping = false;
  let sweepDay;

  function update(now, start, end) {
    const animated = !reducedMotion.matches && typeof needle.animate === 'function';
    if (sweeping && animated && sweepDay === start) return;

    sweeping = false;
    motion?.cancel();
    const angle = time => (time - start) / (end - start) * 360;
    const from = angle(now);
    needle.style.transform = rotate(from).transform;
    const shouldSweep = firstUpdate && animated && from > 0 && end - now > sweepDuration;
    firstUpdate = false;

    if (shouldSweep) {
      sweeping = true;
      sweepDay = start;
      motion = needle.animate(
        [rotate(0), rotate(angle(+now + sweepDuration))],
        { duration: sweepDuration, easing: 'cubic-bezier(.12, .72, .2, 1)', fill: 'both' },
      );
      motion.onfinish = () => {
        sweeping = false;
        update(new Date(), start, end);
      };
      return;
    }

    const duration = Math.min(60_000, end - now);
    if (!animated || duration <= 0) return;
    motion = needle.animate(
      [rotate(from), rotate(angle(+now + duration))],
      { duration, fill: 'forwards' },
    );
  }

  return update;
}
