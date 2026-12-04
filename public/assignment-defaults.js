// Only assignment selectors are defaulted; filters and destination transfers retain their meaning.
export function selectSingleAssignments(root) {
  for (const select of root.querySelectorAll(
    'select[name="project_id"],select[name="equipment_id"],select#ai-chat-project',
  )) {
    if (select.multiple || select.disabled) continue;
    const options = [...select.options].filter((option) => option.value && !option.disabled);
    if (options.length !== 1 || select.value === options[0].value) continue;
    select.value = options[0].value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
