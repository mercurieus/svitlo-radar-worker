const $ = id => document.getElementById(id);
const zone = 'Europe/Kyiv';
const dateFormat = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' });
const svgNamespace = 'http://www.w3.org/2000/svg';
export const labels = { on: 'Є світло', off: 'Відключення', maybe: 'Можливе відключення', unknown: 'Немає даних' };

export function setText(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}

export function hours(minutes) {
  return (minutes / 60).toLocaleString('uk-UA', { maximumFractionDigits: 1 }) + ' год';
}

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function svgElement(tag, attributes) {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function point(fraction, radius) {
  const radians = fraction * Math.PI * 2;
  return [130 + Math.sin(radians) * radius, 130 - Math.cos(radians) * radius];
}

export function renderDial(todaySlots) {
  const count = todaySlots.length;
  const sectorRadius = 85;
  $('dialSegments').replaceChildren(...todaySlots.map((slot, index) => {
    const start = point((index + .04) / count, sectorRadius);
    const end = point((index + .96) / count, sectorRadius);
    return svgElement('path', {
      d: `M${start.join(' ')} A${sectorRadius} ${sectorRadius} 0 0 1 ${end.join(' ')}`,
      class: `dial-slot ${slot.state}`,
    });
  }));
  $('dialHours').replaceChildren(...todaySlots.flatMap((slot, index) => {
    const hour = slot.from.slice(0, 2);
    if (!['00', '06', '12', '18'].includes(hour) || !slot.from.startsWith(hour + ':00')) return [];
    const hourPosition = index / count;
    const [x, y] = point(hourPosition, 112);
    const [x1, y1] = point(hourPosition, 90);
    const [x2, y2] = point(hourPosition, 97);
    const mark = svgElement('line', { x1, y1, x2, y2, class: 'hour-mark' });
    const number = svgElement('text', { x, y });
    number.textContent = hour;
    return [mark, number];
  }));
}

export function renderSchedule(slots, key, showCurrentTime) {
  setText('scheduleDate', dateFormat.format(new Date(`${key}T12:00:00Z`)));
  const chart = $('chartArea');
  const eventList = $('events');
  eventList.replaceChildren();
  let marker;
  if (slots.every(slot => slot.state === 'unknown')) {
    chart.replaceChildren(element('p', 'empty', 'На цю добу поки немає графіка.'));
    setText('totals', '');
    return;
  }

  const bar = element('div', 'timeline');
  bar.style.gridTemplateColumns = `repeat(${slots.length}, minmax(0, 1fr))`;
  bar.setAttribute('aria-hidden', 'true');
  const ruler = element('div', 'times');
  const spans = [];
  for (const [index, slot] of slots.entries()) {
    const block = element('div', `slot ${slot.state}`);
    block.title = `${slot.from}–${slot.to} · ${labels[slot.state]}`;
    bar.append(block);

    if (/^(00|06|12|18):00/.test(slot.from)) {
      const tick = element('span', '', slot.from.slice(0, 5));
      tick.style.left = `${index / slots.length * 100}%`;
      ruler.append(tick);
    }

    const previous = spans.at(-1);
    if (previous?.state === slot.state) {
      previous.to = slot.to;
      previous.end = slot.end;
    } else {
      spans.push({ ...slot });
    }
  }
  const endTick = element('span', '', '24:00');
  endTick.style.left = '100%';
  ruler.append(endTick);
  bar.append(ruler);
  if (showCurrentTime) {
    marker = element('span', 'timeline-now');
    bar.append(marker);
  }
  chart.replaceChildren(bar);

  for (const span of spans) {
    const row = element('li', `event ${span.state}`);
    row.append(
      element('span', 'interval-time', `${span.from} – ${span.to}`),
      element('span', 'state', labels[span.state]),
      element('span', 'duration', hours((span.end - span.start) / 60_000)),
    );
    eventList.append(row);
  }
  const counts = { on: 0, off: 0, maybe: 0, unknown: 0 };
  for (const slot of slots) counts[slot.state]++;
  const totals = [
    `Зі світлом ${hours(counts.on * 30)}`,
    `Відключення ${hours(counts.off * 30)}`,
  ];
  if (counts.maybe) totals.push(`Можливі ${hours(counts.maybe * 30)}`);
  if (counts.unknown) totals.push(`Немає даних ${hours(counts.unknown * 30)}`);
  setText('totals', totals.join(' · '));
  return marker;
}
