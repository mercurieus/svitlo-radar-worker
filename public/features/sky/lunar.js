const radians = Math.PI / 180;
const discRadius = 8;

export function createLunarCalculator({ Observer, Equator, Horizon, Illumination }) {
  const chernivtsi = new Observer(48.292, 25.936, 0);

  function horizontal(body, time) {
    const { ra, dec } = Equator(body, time, chernivtsi, true, true);
    return Horizon(time, chernivtsi, ra, dec, 'normal');
  }

  return time => {
    const moon = horizontal('Moon', time);
    const sun = horizontal('Sun', time);
    const separation = (sun.azimuth - moon.azimuth) * radians;
    const altitude = moon.altitude * radians;
    const solarAltitude = sun.altitude * radians;
    const right = Math.cos(solarAltitude) * Math.sin(separation);
    const up = Math.cos(altitude) * Math.sin(solarAltitude) -
      Math.sin(altitude) * Math.cos(solarAltitude) * Math.cos(separation);
    const { phase_fraction: illuminated } = Illumination('Moon', time);

    // Compress the real horizontal coordinates into the illustrated sky.
    const azimuthFromSouth = ((moon.azimuth + 360) % 360) - 180;
    return {
      x: 49 + azimuthFromSouth * .085,
      y: 80 - Math.max(0, moon.altitude) * .86,
      rotation: Math.atan2(-up, right) / radians,
      illuminated,
      opacity: Math.max(0, Math.min(1, moon.altitude / 6)),
    };
  };
}

export function lunarDiscPath(illuminated) {
  if (illuminated <= .001) return '';
  // The illuminated rim is circular. The terminator is an ellipse that
  // narrows to a line at quarter phase and reverses for a gibbous Moon.
  const terminator = Math.abs(2 * illuminated - 1) * discRadius;
  const sweep = illuminated > .5 ? 1 : 0;
  return `M30 22 A8 8 0 0 1 30 38 A${terminator} 8 0 0 ${sweep} 30 22Z`;
}
