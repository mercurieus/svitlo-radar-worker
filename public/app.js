import { buildDaySlots, currentSchedule, dayKey } from './schedule.js';
import { createGroupPicker } from './group-picker.js';
import { element, hours, labels, renderDial, renderSchedule, setText } from './schedule-view.js';
import { connectMoon } from './sky-view.js';

const $ = id => document.getElementById(id);
const debug = new URLSearchParams(location.search).get('debug') === '1';
$('diagnostics').hidden = !debug;

const zone = 'Europe/Kyiv';
const clockFormat = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const staleAfter = 20 * 60 * 1000;
const currentLabels = { on: 'За графіком є світло', off: 'Відключення за графіком', maybe: labels.maybe, unknown: labels.unknown };
const groupSelect = $('group');
const state = { group: '1', day: 0, status: null, entries: [], raw: debug ? {} : null };
const picker = createGroupPicker(groupSelect, $('choices-library'), group => {
  if (group === state.group) return;
  state.group = group;
  loadSchedule();
});
const moon = connectMoon($('lunar'), $('astronomy-library'));
state.group = picker.initialGroup;
const tabs = document.querySelectorAll('[data-day]');
let loading = false;
let scheduleVersion = 0;
let loadedGroup;
let scheduleUpdatedAt;
let todayKey;
let tomorrowKey;
let todaySlots = [];
let tomorrowSlots = [];
let timelineMarker;
let lastMinute;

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

function renderSelectedDay() {
  const today = state.day === 0;
  timelineMarker = renderSchedule(today ? todaySlots : tomorrowSlots, today ? todayKey : tomorrowKey, today);
}

function rebuildSchedule(now) {
  todayKey = dayKey(0, now);
  todaySlots = buildDaySlots(todayKey, state.entries);
  tomorrowKey = dayKey(1, now);
  tomorrowSlots = buildDaySlots(tomorrowKey, state.entries);
  renderDial(todaySlots);
  renderSelectedDay();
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
  moon.update(now);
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
    if (groups.status === 'fulfilled') state.group = picker.render(Array.isArray(groups.value.groups) ? groups.value.groups : [], state.group);
    else if (groupSelect.options.length === 1 && !loadedGroup) state.group = picker.render([], state.group);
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
for (const tab of tabs) {
  tab.addEventListener('click', () => {
    state.day = Number(tab.dataset.day);
    for (const button of tabs) button.setAttribute('aria-pressed', String(button === tab));
    renderSelectedDay();
    updateNow(new Date(), true);
  });
}

loadAll();
updateNow();
setInterval(updateNow, 1000);
setInterval(loadAll, 5 * 60_000);
document.addEventListener('visibilitychange', () => updateNow());
