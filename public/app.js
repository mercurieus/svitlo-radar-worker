import { buildDaySlots, currentSchedule, dayKey } from './features/schedule/schedule.js';
import { createDialHand, createTimelineIndicator } from './features/schedule/dial-hand.js';
import { createGroupPicker } from './features/groups/group-picker.js';
import { hours, labels, renderDial, renderSchedule } from './features/schedule/schedule-view.js';
import { connectMoon } from './features/sky/sky-view.js';

import { requestJson } from './services/schedule-api.js';
import { byId as $, element, setText } from './shared/dom.js';
const debug = new URLSearchParams(location.search).get('debug') === '1';
$('diagnostics').hidden = !debug;
$('debug-preview').hidden = !debug;
const previewSelect = $('preview-power');
let previewPower = '';
let previewSlot;
let groupFetchSlot;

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
const updateDialHand = createDialHand($('dialNeedle'));
const updateTimelineIndicator = createTimelineIndicator();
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
let scheduleView;
let lastMinute;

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
  scheduleView = renderSchedule(today ? todaySlots : tomorrowSlots, today ? todayKey : tomorrowKey, today);
  $('legend-now').hidden = !scheduleView.marker;
}

function rebuildSchedule(now) {
  todayKey = dayKey(0, now);
  todaySlots = buildDaySlots(todayKey, state.entries);
  tomorrowKey = dayKey(1, now);
  tomorrowSlots = buildDaySlots(tomorrowKey, state.entries);
  if (previewPower) {
    const current = [...todaySlots, ...tomorrowSlots].find(slot => now >= slot.start && now < slot.end);
    const start = current.start;
    const end = start + 2 * (current.end - start);
    const sample = slot => {
      if (previewPower === 'unknown') return { ...slot, state: 'unknown' };
      if (slot.start >= start && slot.start < end) return { ...slot, state: previewPower };
      const upcomingOutage = previewPower === 'on' && slot.start >= end && slot.start < end + 3_600_000;
      return { ...slot, state: upcomingOutage ? 'off' : 'on' };
    };
    todaySlots = todaySlots.map(sample);
    tomorrowSlots = tomorrowSlots.map(sample);
  }
  renderDial(todaySlots);
  renderSelectedDay();
}

function updateCurrentState(now) {
  const hasFreshSchedule = state.status?.status === 'ok' && loadedGroup === state.group &&
    Number.isFinite(scheduleUpdatedAt) && now - scheduleUpdatedAt <= staleAfter;
  const { power, next, end, minutes, uncertain, possible } = (previewPower || hasFreshSchedule)
    ? currentSchedule([...todaySlots, ...tomorrowSlots], now)
    : { power: 'unknown' };
  $('hero').dataset.power = power;
  setText('currentPower', currentLabels[power]);
  const highlighted = power === 'off' ? possible ?? next : next;
  setText('heroTime', highlighted ? clockFormat.format(highlighted.start) : power === 'maybe' ? '' : '—');

  if (power === 'off') {
    const day = slot => dayKey(0, new Date(slot.start)) === todayKey ? 'Сьогодні' : 'Завтра';
    if (possible) {
      setText('heroLabel', labels.maybe);
      const possibleDay = day(possible);
      const poweredTime = next && `${day(next) === possibleDay ? '' : day(next).toLowerCase() + ' '}${next.from}`;
      setText('heroDetail', poweredTime ? `${possibleDay} · світло за графіком з ${poweredTime}` : possibleDay);
    } else {
      setText('heroLabel', next
        ? uncertain ? 'Заживлення за графіком' : 'Очікуване відновлення'
        : 'Відключення за графіком');
      setText('heroDetail', next ? `${day(next)} за графіком` : 'Час відновлення поки невідомий');
    }
  } else if (power === 'on') {
    if (next?.state === 'maybe' || next?.state === 'unknown') {
      const day = dayKey(0, new Date(next.start)) === todayKey ? 'Сьогодні' : 'Завтра';
      setText('heroLabel', labels[next.state]);
      setText('heroDetail', next.state === 'maybe'
        ? `${day} · за графіком`
        : `${day} · з цього часу в графіку немає даних`);
      return;
    }
    setText('heroLabel', next ? 'Наступне відключення' : 'За графіком є світло');
    const nextDay = next && dayKey(0, new Date(next.start)) !== todayKey ? 'Завтра · ' : '';
    const daySuffix = slot => dayKey(0, new Date(slot.start)) !== dayKey(0, new Date(next.start)) ? ' наступного дня' : '';
    const restoration = possible
      ? `Можливе заживлення з ${possible.from}${daySuffix(possible)}` +
        (end ? ` · світло за графіком з ${end.from}${daySuffix(end)}` : '')
      : end ? `До ${end.from}${daySuffix(end)} · ${hours(minutes)}` : 'Час завершення поки невідомий';
    setText('heroDetail', next
      ? nextDay + restoration
      : 'Найближче відключення не визначено');
  } else if (power === 'maybe') {
    setText('heroLabel', labels.maybe);
    const tomorrow = next && dayKey(0, new Date(next.start)) !== todayKey;
    setText('heroDetail', next
      ? tomorrow ? 'Завтра за графіком має бути світло' : 'Із цього часу за графіком має бути світло'
      : 'Наступний час зі світлом поки невідомий');
  } else {
    setText('heroLabel', 'Стан за графіком невідомий');
    setText('heroDetail', 'Перегляньте доступні інтервали нижче');
  }
}

function updateNow(now = new Date(), force = false) {
  const minute = Math.floor(now.getTime() / 60_000);
  if (!force && minute === lastMinute) return;
  lastMinute = minute;
  moon.update(now);
  const slot = Math.floor(now.getTime() / 1_800_000);
  if (todayKey !== dayKey(0, now) || (previewPower && slot !== previewSlot)) {
    previewSlot = slot;
    rebuildSchedule(now);
  }

  const time = clockFormat.format(now);
  $('currentTime').dateTime = time;
  setText('currentTime', time);
  renderFreshness(now);
  updateCurrentState(now);

  const start = todaySlots[0].start;
  const end = todaySlots.at(-1).end;
  updateDialHand(now, start, end);
  updateTimelineIndicator(scheduleView.marker, now, start, end);
  scheduleView.updateActiveInterval?.(now);
  if (groupFetchSlot !== undefined && slot !== groupFetchSlot) loadAll();
}

function setScheduleLoading(isLoading) {
  $('hero-loader').hidden = !isLoading;
  $('chartArea').setAttribute('aria-busy', String(isLoading));
}

async function loadSchedule(resetError = true) {
  if (resetError) showError();
  const group = state.group;
  const version = ++scheduleVersion;
  const path = `/api/schedule?group=${encodeURIComponent(group)}`;
  updateDebug(path);
  if (loadedGroup !== group) {
    setScheduleLoading(true);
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
  } finally {
    if (version === scheduleVersion && group === state.group) setScheduleLoading(false);
  }
  rebuildSchedule(new Date());
  updateNow(new Date(), true);
  updateDebug();
}

async function loadAll() {
  if (loading) return;
  loading = true;
  groupFetchSlot = Math.floor(Date.now() / 1_800_000);
  const versionAtStart = scheduleVersion;
  $('reload').disabled = true;
  showError();
  try {
    const [status, groups] = await Promise.allSettled([requestJson('/api/status'), requestJson('/api/groups?preview=1')]);
    state.status = status.status === 'fulfilled' ? status.value : null;
    if (groups.status === 'fulfilled') state.group = picker.render(Array.isArray(groups.value.groups) ? groups.value.groups : [], state.group);
    else if (groupSelect.options.length === 1 && !loadedGroup) state.group = picker.render([], state.group);
    else picker.clearPreviews();
    if (debug) {
      state.raw.status = status.status === 'fulfilled' ? status.value : status.reason.message;
      state.raw.groups = groups.status === 'fulfilled' ? groups.value : groups.reason.message;
    }
    updateNow(new Date(), true);
    await loadSchedule(false);
  } catch (error) {
    if (versionAtStart === scheduleVersion) setScheduleLoading(false);
    showError(debug ? error.message : 'Не вдалося оновити дані. Спробуйте ще раз.');
  } finally {
    loading = false;
    $('reload').disabled = false;
    updateNow(new Date(), true);
  }
}

$('reload').addEventListener('click', loadAll);
if (debug) {
  previewSelect.addEventListener('change', () => {
    previewPower = previewSelect.value;
    setText('preview-description', previewPower ? 'Тестовий графік' : '');
    const now = new Date();
    rebuildSchedule(now);
    updateNow(now, true);
  });
}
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
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) updateNow(new Date(), true);
});
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => updateNow(new Date(), true));
