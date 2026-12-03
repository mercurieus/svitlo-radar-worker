import { buildDaySlots, currentSchedule, dayKey } from './schedule.js';

const $ = id => document.getElementById(id);
const debug = new URLSearchParams(location.search).get('debug') === '1';
$('diagnostics').hidden = !debug;

const zone = 'Europe/Kyiv';
const clockFormat = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const dateFormat = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' });
const svgNamespace = 'http://www.w3.org/2000/svg';
const staleAfter = 20 * 60 * 1000;
const labels = { on: 'Є світло', off: 'Відключення', maybe: 'Можливе відключення', unknown: 'Немає даних' };
const currentLabels = { on: 'За графіком є світло', off: 'Відключення за графіком', maybe: labels.maybe, unknown: labels.unknown };
const state = { group: '1', day: 0, status: null, entries: [], raw: debug ? {} : null };
const tabs = document.querySelectorAll('[data-day]');
let loading = false;
let scheduleVersion = 0;
let loadedGroup;
let scheduleUpdatedAt;
let todayKey;
let todaySlots = [];
let tomorrowSlots = [];
let timelineMarker;
let lastMinute;

function setText(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}

function hours(minutes) {
  return (minutes / 60).toLocaleString('uk-UA', { maximumFractionDigits: 1 }) + ' год';
}

function element(tag, className, text) {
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

async function requestJson(path) {
  const response = await fetch(path, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
  });
  const data = await response.json();
  if (!response.ok && !(path === '/api/status' && data.status === 'waiting')) {
    throw new Error(`${path}: HTTP ${response.status}`);
  }
  return data;
}

function showError(message = '') {
  const error = $('error');
  error.textContent = message;
  error.hidden = !message;
}

function renderGroups(groups) {
  const choices = groups.length ? groups.map(group => group.groupNumber) : Array.from({ length: 12 }, (_, i) => i + 1);
  const select = $('group');
  select.replaceChildren(...choices.map(group => new Option(`Черга ${group}`, String(group))));
  if (choices.some(group => String(group) === state.group)) select.value = state.group;
  state.group = select.value;
}

function renderFreshness(now) {
  const updated = Date.parse(state.status?.updated_at);
  if (state.status?.status === 'waiting') return setText('freshness', 'Очікуємо дані');
  if (!Number.isFinite(updated)) return setText('freshness', loading ? 'Перевіряємо оновлення…' : 'Час оновлення невідомий');

  const time = clockFormat.format(updated);
  const date = dayKey(0, new Date(updated)) === dayKey(0, now) ? '' : dateFormat.format(updated) + ', ';
  const stale = state.status.status === 'stale' || now - updated > staleAfter;
  setText('freshness', (stale ? 'Дані застаріли · ' : 'Оновлено о ') + date + time);
}

function updateDebug(path) {
  if (!debug) return;
  if (path) $('scheduleLink').href = path;
  setText('rawJson', JSON.stringify(state.raw, null, 2).slice(0, 90_000));
}

function point(fraction, radius) {
  const radians = fraction * Math.PI * 2;
  return [130 + Math.sin(radians) * radius, 130 - Math.cos(radians) * radius];
}

function renderDial() {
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

function renderSchedule() {
  const slots = state.day === 0 ? todaySlots : tomorrowSlots;
  const key = state.day === 0 ? todayKey : dayKey(1, new Date(todaySlots[0].start));
  setText('scheduleDate', dateFormat.format(new Date(`${key}T12:00:00Z`)));
  const chart = $('chartArea');
  const eventList = $('events');
  eventList.replaceChildren();
  timelineMarker = undefined;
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
  if (state.day === 0) {
    timelineMarker = element('span', 'timeline-now');
    bar.append(timelineMarker);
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
}

function rebuildSchedule(now) {
  todayKey = dayKey(0, now);
  todaySlots = buildDaySlots(todayKey, state.entries);
  tomorrowSlots = buildDaySlots(dayKey(1, now), state.entries);
  renderDial();
  renderSchedule();
}

function updateCurrentState(now) {
  const hasFreshSchedule = state.status?.status === 'ok' && loadedGroup === state.group &&
    Number.isFinite(scheduleUpdatedAt) && now - scheduleUpdatedAt <= staleAfter;
  const { power, next, end, minutes } = hasFreshSchedule
    ? currentSchedule([...todaySlots, ...tomorrowSlots], now)
    : { power: 'unknown' };
  $('hero').dataset.power = power;
  setText('currentPower', currentLabels[power]);
  setText('heroTime', next ? clockFormat.format(next.start) : '—');

  if (power === 'off') {
    setText('heroLabel', next ? 'Очікуване відновлення' : 'Відключення за графіком');
    setText('heroDetail', !next ? 'Час відновлення поки невідомий' :
      dayKey(0, new Date(next.start)) === todayKey ? 'Сьогодні за графіком' : 'Завтра за графіком');
  } else if (power === 'on') {
    setText('heroLabel', next ? 'Наступне відключення' : 'За графіком є світло');
    const nextDay = next && dayKey(0, new Date(next.start)) !== todayKey ? 'Завтра · ' : '';
    const endDay = end && next && dayKey(0, new Date(end.start)) !== dayKey(0, new Date(next.start)) ? ' наступного дня' : '';
    setText('heroDetail', next
      ? nextDay + (end ? `До ${end.from}${endDay} · ${hours(minutes)}` : 'Час завершення поки невідомий')
      : 'Найближче відключення не визначено');
  } else {
    setText('heroLabel', power === 'maybe' ? labels.maybe : 'Стан за графіком невідомий');
    setText('heroDetail', power === 'maybe' ? 'У графіку позначено можливе відключення' : 'Перегляньте доступні інтервали нижче');
  }
}

function updateNow(now = new Date(), force = false) {
  const minute = Math.floor(now.getTime() / 60_000);
  if (!force && minute === lastMinute) return;
  lastMinute = minute;
  if (todayKey !== dayKey(0, now)) rebuildSchedule(now);

  const time = clockFormat.format(now);
  $('currentTime').dateTime = time;
  setText('currentTime', time);
  renderFreshness(now);
  updateCurrentState(now);

  const start = todaySlots[0].start;
  const duration = todaySlots.at(-1).end - start;
  const progress = (now - start) / duration;
  $('dialNeedle').setAttribute('transform', `rotate(${progress * 360} 130 130)`);
  if (timelineMarker) timelineMarker.style.left = `${progress * 100}%`;
}

async function loadSchedule(resetError = true) {
  if (resetError) showError();
  const group = state.group;
  const version = ++scheduleVersion;
  const path = `/api/schedule?group=${encodeURIComponent(group)}`;
  updateDebug(path);
  if (loadedGroup !== group) {
    state.entries = [];
    rebuildSchedule(new Date());
    updateNow(new Date(), true);
    $('chartArea').replaceChildren(element('p', 'empty', 'Завантажуємо графік…'));
  }

  try {
    const data = await requestJson(path);
    if (version !== scheduleVersion || group !== state.group) return;
    state.entries = Array.isArray(data.schedule) ? data.schedule : [];
    loadedGroup = group;
    scheduleUpdatedAt = Date.parse(data.updatedAt);
    if (debug) {
      state.raw.schedule = data;
      delete state.raw.scheduleError;
    }
  } catch (error) {
    if (version !== scheduleVersion || group !== state.group) return;
    state.entries = [];
    loadedGroup = undefined;
    scheduleUpdatedAt = undefined;
    if (debug) state.raw.scheduleError = error.message;
    showError(debug ? error.message : 'Не вдалося завантажити графік. Спробуйте оновити дані.');
  }
  rebuildSchedule(new Date());
  updateNow(new Date(), true);
  updateDebug();
}

async function loadAll() {
  if (loading) return;
  loading = true;
  $('reload').disabled = true;
  showError();
  try {
    const [status, groups] = await Promise.allSettled([requestJson('/api/status'), requestJson('/api/groups')]);
    state.status = status.status === 'fulfilled' ? status.value : null;
    if (groups.status === 'fulfilled') renderGroups(Array.isArray(groups.value.groups) ? groups.value.groups : []);
    else if ($('group').options.length === 1 && !loadedGroup) renderGroups([]);
    if (debug) {
      state.raw.status = status.status === 'fulfilled' ? status.value : status.reason.message;
      state.raw.groups = groups.status === 'fulfilled' ? groups.value : groups.reason.message;
    }
    updateNow(new Date(), true);
    await loadSchedule(false);
  } catch (error) {
    showError(debug ? error.message : 'Не вдалося оновити дані. Спробуйте ще раз.');
  } finally {
    loading = false;
    $('reload').disabled = false;
    updateNow(new Date(), true);
  }
}

$('reload').addEventListener('click', loadAll);
$('group').addEventListener('change', () => {
  state.group = $('group').value;
  loadSchedule();
});
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    state.day = Number(tab.dataset.day);
    for (const button of tabs) button.setAttribute('aria-pressed', String(button === tab));
    renderSchedule();
    updateNow(new Date(), true);
  });
}

loadAll();
updateNow();
setInterval(updateNow, 1000);
setInterval(loadAll, 5 * 60_000);
document.addEventListener('visibilitychange', () => updateNow());
