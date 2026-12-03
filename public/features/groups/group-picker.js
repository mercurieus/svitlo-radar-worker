const groupKey = 'svitloradar.group';

export function createGroupPicker(select, library, onChange) {
  let groupPicker;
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
    const values = (groups.length ? groups.map(group => group.groupNumber) : Array.from({ length: 12 }, (_, i) => i + 1)).map(String);
    const selected = values.includes(preferred) ? preferred : values[0];
    const options = Array.from(select.options, option => option.value);
    if (options.length === values.length && values.every((value, index) => options[index] === value) &&
        select.value === selected) return selected;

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
    return selected;
  }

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

  if (select.ownerDocument.defaultView.Choices) enhanceGroupPicker();
  else library.addEventListener('load', enhanceGroupPicker, { once: true });

  return { initialGroup: rememberedGroup(), render };
}
