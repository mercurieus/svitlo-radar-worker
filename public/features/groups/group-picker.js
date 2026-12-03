import { setupAddressLookup } from './address-lookup.js';
import { element } from '../../shared/dom.js';
import { dayKey } from '../schedule/schedule.js';
import { labels } from '../schedule/schedule-view.js';

const groupKey = 'svitloradar.group';
const shortDate = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function createGroupPicker(select, library, onChange) {
  let groupPicker;
  let previews = new Map();

  function renderPreviews() {
    const dropdown = select.closest('.group-control')?.querySelector('.choices__list--dropdown');
    if (!dropdown) return;
    const today = dayKey(0);
    const tomorrow = dayKey(1);
    for (const option of dropdown.querySelectorAll('[data-choice][data-value]')) {
      const value = option.dataset.value;
      const preview = previews.get(value);
      const current = preview?.current ?? 'unknown';
      const head = element('span', 'group-preview-head');
      const status = element('span', `group-preview-state ${current}`, labels[current]);
      head.append(element('strong', 'group-preview-label', `Черга ${value}`), status);
      option.replaceChildren(head);

      const next = preview?.next;
      if (!next) continue;
      const time = new Date(next.at);
      const date = dayKey(0, time);
      const day = date === today ? '' : date === tomorrow ? 'Завтра · ' : shortDate.format(time) + ' · ';
      const line = element('span', 'group-preview-next');
      line.append(element('span', '', labels[next.state]), element('strong', '', day + clock.format(time)));
      option.append(line);
    }
  }
  const storage = () => select.ownerDocument.defaultView.localStorage;

  function enhanceGroupPicker() {
    const Choices = select.ownerDocument.defaultView.Choices;
    if (!Choices) return;
    groupPicker = new Choices(select, {
      searchEnabled: false,
      shouldSort: false,
      allowHTML: false,
      labelId: 'group-label',
      itemSelectText: '',
      noChoicesText: 'Немає доступних черг',
    });
    renderPreviews();
  }

  function rememberedGroup() {
    try {
      const saved = storage().getItem(groupKey);
      if (/^(?:[1-9]|1[0-2])$/.test(saved ?? '')) return saved;
    } catch {
      // Storage can be unavailable in restricted browser sessions.
    }
    return '1';
  }

  function render(groups, preferred) {
    previews = new Map(groups.map(group => [String(group.groupNumber), group.preview]));
    const values = (groups.length ? groups.map(group => group.groupNumber) : Array.from({ length: 12 }, (_, i) => i + 1)).map(String);
    const selected = values.includes(preferred) ? preferred : values[0];
    const options = Array.from(select.options, option => option.value);
    if (options.length === values.length && values.every((value, index) => options[index] === value) &&
        select.value === selected) {
      renderPreviews();
      return selected;
    }

    if (groupPicker) {
      groupPicker.setChoices(values.map(value => ({
        value,
        label: `Черга ${value}`,
        selected: value === selected,
      })), 'value', 'label', true, true, true);
    } else {
      select.replaceChildren(...values.map(value => new Option(`Черга ${value}`, value)));
      select.value = selected;
    }
    renderPreviews();
    return selected;
  }

  select.addEventListener('showDropdown', renderPreviews);
  select.addEventListener('change', () => {
    const group = select.value;
    if (!group) return;
    try {
      storage().setItem(groupKey, group);
    } catch {
      // The group still works for the current page.
    }
    onChange(group);
  });

  function selectLookupGroup(group) {
    if (!Array.from(select.options).some(option => option.value === group && !option.disabled)) return false;
    if (groupPicker) groupPicker.setChoiceByValue(group);
    else select.value = group;
    if (select.value !== group) return false;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  const lookup = select.ownerDocument.querySelector('.group-lookup');
  setupAddressLookup(lookup, select.ownerDocument.getElementById('address-lookup'), selectLookupGroup);

  if (select.ownerDocument.defaultView.Choices) enhanceGroupPicker();
  else library.addEventListener('load', enhanceGroupPicker, { once: true });

  function clearPreviews() {
    previews.clear();
    renderPreviews();
  }

  return { initialGroup: rememberedGroup(), render, clearPreviews };
}
