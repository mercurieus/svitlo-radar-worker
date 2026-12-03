import { element } from '../../shared/dom.js';

const normalize = value => String(value).normalize('NFKC').toLocaleLowerCase('uk-UA')
  .replace(/[’ʼ`]/g, "'").trim();
const streetKey = value => normalize(value)
  .replace(/^(?:вул(?:иця)?|пров(?:улок)?|просп(?:ект)?|пл(?:оща)?)\.?\s+/u, '')
  .replace(/\s+/g, ' ');
const houseKey = value => normalize(value).replace(/\s+/g, '');

function knownGroups(rows) {
  const groups = new Set();
  for (const [, group] of rows) {
    const number = String(group);
    if (!/^(?:[1-9]|1[0-2])$/.test(number)) return [];
    groups.add(number);
  }
  return [...groups].sort((a, b) => Number(a) - Number(b));
}

function matchStreets(streets, input) {
  const query = streetKey(input);
  if (!query) return [];
  const selected = streets.find(({ name }) => normalize(name) === normalize(input));
  if (selected) return [selected];
  const exact = streets.filter(({ key }) => key === query);
  if (exact.length) return exact;
  if (query.length < 2) return [];
  const starts = streets.filter(({ key }) => key.startsWith(query));
  return [...starts, ...streets.filter(({ key }) => key.includes(query) && !key.startsWith(query))];
}

export function setupAddressLookup(link, dialog, onSelectGroup) {
  if (typeof dialog?.showModal !== 'function') return;
  const form = dialog.querySelector('#address-form');
  const { district, city, street, house } = form.elements;
  const suggestions = dialog.querySelector('#address-streets');
  const citySuggestions = dialog.querySelector('#address-cities');
  const houses = dialog.querySelector('#address-houses');
  const result = dialog.querySelector('#address-result');
  const apply = dialog.querySelector('#address-apply');
  const clear = form.querySelector('#address-clear');
  const cityField = city.closest('.address-field');
  const fieldClears = Array.from(form.querySelectorAll('[data-clear-field]'), button => ({
    button, input: form.elements.namedItem(button.dataset.clearField),
  }));
  let matchedGroup;
  let directory;
  let cities = [];
  let selectedCity;
  let pending;
  let streets = [];
  let cityGroups = [];
  let currentStreet;

  function showGroup(group, scope) {
    result.textContent = `Черга ${group} ${scope}.`;
    matchedGroup = group;
    apply.textContent = `Обрати чергу ${group}`;
    apply.hidden = false;
  }

  function updateResult() {
    matchedGroup = undefined;
    apply.hidden = true;
    clear.disabled = !street.value && !house.value && (city.disabled || !city.value);
    const matches = matchStreets(streets, street.value);
    const match = matches.length === 1 ? matches[0] : undefined;
    const buttons = matches.length > 1 ? matches.slice(0, 6).map(entry => {
      const button = element('button', '', entry.name);
      button.type = 'button';
      button.addEventListener('click', () => {
        street.value = entry.name;
        updateResult();
        (house.disabled ? street : house).focus();
      });
      return button;
    }) : [];
    suggestions.replaceChildren(...buttons);
    suggestions.hidden = buttons.length === 0;

    if (match !== currentStreet) {
      currentStreet = match;
      house.value = '';
      const numbers = new Set(match?.rows.map(([number]) => String(number)));
      houses.replaceChildren(...Array.from(numbers, number => new Option(number)));
    }
    house.disabled = !match || match.rows.length === 0;
    for (const { button, input } of fieldClears) button.hidden = input.disabled || !input.value;

    if (!street.value.trim()) {
      if (cityGroups.length === 1) showGroup(cityGroups[0], 'для всього населеного пункту за наявними даними');
      else result.textContent = selectedCity ? 'Введіть назву вулиці.' : directory ? 'Оберіть населений пункт.' : '';
      return;
    }
    if (!match) {
      result.textContent = matches.length > 1 ? 'Уточніть вулицю.' :
        streetKey(street.value).length < 2 ? 'Введіть щонайменше дві літери.' : 'Вулицю не знайдено.';
      return;
    }
    const number = houseKey(house.value);
    if (!number) {
      if (match.groups.length === 1) showGroup(match.groups[0], `для всієї вулиці «${match.name}» за наявними даними`);
      else result.textContent = `Вкажіть номер будинку на вулиці «${match.name}».`;
      return;
    }
    const rows = match.rows.filter(([entry]) => houseKey(entry) === number);
    const groups = knownGroups(rows);
    if (groups.length === 1) showGroup(groups[0], `для адреси «${match.name}, ${rows[0][0]}»`);
    else if (groups.length > 1) result.textContent = `За цією адресою є кілька черг: ${groups.join(', ')}. Уточніть чергу в офіційному пошуку.`;
    else result.textContent = 'Чергу для цього будинку не знайдено. Перевірте номер або скористайтеся офіційним пошуком.';
  }

  function updateStreets() {
    const query = normalize(city.value);
    const matches = query.length > 1 ? cities.filter(name => normalize(name).includes(query)) : [];
    selectedCity = cities.find(name => normalize(name) === query) ?? (matches.length === 1 ? matches[0] : undefined);
    street.value = house.value = '';
    streets = Object.entries(directory?.[selectedCity] ?? {}).map(([name, entries]) => {
      const rows = Array.isArray(entries) ? entries.filter(row => Array.isArray(row) && row.length >= 2) : [];
      return { name, key: streetKey(name), rows, groups: knownGroups(rows) };
    }).sort((a, b) => a.name.localeCompare(b.name, 'uk'));
    const groups = new Set(streets.flatMap(entry => entry.groups));
    cityGroups = streets.every(entry => entry.groups.length > 0) ? [...groups] : [];
    street.disabled = streets.length === 0;
    updateResult();
  }

  async function loadDistrict() {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    directory = undefined;
    cities = [];
    city.value = '';
    cityField.hidden = false;
    citySuggestions.replaceChildren();
    city.disabled = true;
    updateStreets();
    result.textContent = 'Завантажуємо адреси…';
    try {
      const response = await fetch(`/api/address-directory?district=${district.value}`, { signal: controller.signal });
      if (!response.ok) throw new Error('Directory request failed');
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid address directory');
      cities = Object.keys(data).sort((a, b) => a.localeCompare(b, 'uk'));
      if (!cities.length) throw new Error('Empty address directory');
      directory = data;
      citySuggestions.replaceChildren(...cities.map(name => new Option(name)));
      city.value = cities.length === 1 ? cities[0] : '';
      cityField.hidden = cities.length === 1;
      city.disabled = cities.length === 1;
      updateStreets();
    } catch {
      if (!controller.signal.aborted) result.textContent = 'Не вдалося завантажити адреси. Скористайтеся офіційним пошуком.';
    }
  }

  district.addEventListener('change', loadDistrict);
  city.addEventListener('input', updateStreets);
  street.addEventListener('input', updateResult);
  house.addEventListener('input', updateResult);
  form.addEventListener('submit', event => event.preventDefault());

  for (const { button, input } of fieldClears) {
    button.addEventListener('click', () => {
      input.value = '';
      input.focus();
      if (input === city) updateStreets();
      else updateResult();
    });
  }

  clear.addEventListener('click', () => {
    const firstField = city.disabled ? street : city;
    firstField.value = '';
    firstField.focus();
    updateStreets();
  });

  apply.addEventListener('click', () => {
    if (!matchedGroup) return;
    if (onSelectGroup(matchedGroup)) dialog.close();
    else result.textContent = 'Ця черга зараз недоступна у списку.';
  });

  link.setAttribute('aria-haspopup', 'dialog');
  link.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.showModal();
    if (!directory) loadDistrict();
  });
  dialog.addEventListener('close', () => {
    pending?.abort();
    link.focus();
  });
}
