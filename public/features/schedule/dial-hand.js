export function createDialHand(needle) {
  const reducedMotion = needle.ownerDocument.defaultView.matchMedia('(prefers-reduced-motion: reduce)');
  let motion;

  return (now, start, end) => {
    motion?.cancel();
    const dayLength = end - start;
    const angle = time => (time - start) / dayLength * 360;
    const from = angle(now);
    needle.style.transform = `rotate(${from}deg)`;
    if (reducedMotion.matches || typeof needle.animate !== 'function') return;

    const duration = Math.min(60_000, end - now);
    if (duration <= 0) return;
    motion = needle.animate(
      [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${angle(+now + duration)}deg)` }],
      { duration, fill: 'forwards' },
    );
  };
}
