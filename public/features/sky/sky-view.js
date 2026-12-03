import { createLunarCalculator, lunarDiscPath } from './lunar.js';

export function connectMoon(element, library) {
  const disc = element.querySelector('.lunar-disc');
  const phase = element.querySelector('.lunar-phase');
  const halo = element.querySelector('.lunar-halo');
  const browser = element.ownerDocument.defaultView;
  let calculate;
  let displayedMinute;

  function update(time) {
    if (!calculate) return;
    const minute = Math.floor(time.getTime() / 60_000);
    if (minute === displayedMinute) return;
    displayedMinute = minute;

    const moon = calculate(time);
    element.hidden = moon.opacity === 0;
    if (element.hidden) return;
    element.style.setProperty('--moon-x', `${moon.x}%`);
    element.style.setProperty('--moon-y', `${moon.y}%`);
    element.style.opacity = moon.opacity;
    phase.setAttribute('d', lunarDiscPath(moon.illuminated));
    disc.setAttribute('transform', `rotate(${moon.rotation} 30 30)`);
    halo.setAttribute('opacity', .2 + .8 * moon.illuminated);
  }

  function initialize() {
    if (!browser.Astronomy) return;
    calculate = createLunarCalculator(browser.Astronomy);
    update(new Date());
  }

  if (browser.Astronomy) initialize();
  else library.addEventListener('load', initialize, { once: true });

  return { update };
}
