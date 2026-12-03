const sweepDuration = 1700;

export function createTimeIndicator(frameAt) {
  let motion;
  let animatedElement;
  let firstUpdate = true;
  let sweepDay;

  function update(element, now, start, end) {
    if (!element) {
      motion?.cancel();
      sweepDay = undefined;
      animatedElement = undefined;
      return;
    }

    const reducedMotion = element.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
    const animated = !reducedMotion.matches && typeof element.animate === 'function';
    if (sweepDay === start && animated && animatedElement === element) return;

    sweepDay = undefined;
    motion?.cancel();
    animatedElement = element;
    const progress = time => (time - start) / (end - start);
    const from = progress(now);
    Object.assign(element.style, frameAt(from));
    const shouldSweep = firstUpdate && animated && from > 0 && end - now > sweepDuration;
    firstUpdate = false;

    if (shouldSweep) {
      sweepDay = start;
      motion = element.animate(
        [frameAt(0), frameAt(progress(+now + sweepDuration))],
        { duration: sweepDuration, easing: 'cubic-bezier(.12, .72, .2, 1)', fill: 'both' },
      );
      motion.onfinish = () => {
        sweepDay = undefined;
        update(element, new Date(), start, end);
      };
      return;
    }

    const duration = Math.min(60_000, end - now);
    if (!animated || duration <= 0) return;
    motion = element.animate(
      [frameAt(from), frameAt(progress(+now + duration))],
      { duration, fill: 'forwards' },
    );
  }

  return update;
}

export function createDialHand(needle) {
  const update = createTimeIndicator(progress => ({ transform: `rotate(${progress * 360}deg)` }));
  return (now, start, end) => update(needle, now, start, end);
}

export function createTimelineIndicator() {
  return createTimeIndicator(progress => ({ left: `${progress * 100}%` }));
}
