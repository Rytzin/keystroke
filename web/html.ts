export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// With a `mode`, the checkbox is only shown while its controls are in that mode.
export function renderCheckbox(
  className: string,
  label: string,
  { checked = false, mode }: { checked?: boolean; mode?: string } = {},
): string {
  return `
      <label class="toggle-label"${mode === undefined ? '' : ` data-only-mode="${mode}"`}>
        <input type="checkbox" class="${className}"${checked ? ' checked' : ''} />
        ${label}
      </label>`;
}

export function renderSegmented(label: string, attribute: string, options: ReadonlyArray<{ value: string; text: string }>, active?: string): string {
  const buttons = options.map(
    ({ value, text }) =>
      `<button type="button" class="segment${value === active ? ' active' : ''}" ${attribute}="${value}">${text}</button>`,
  );
  return `<div class="segmented" role="group" aria-label="${label}">${buttons.join('')}</div>`;
}

export function renderEmptyMessage(text: string): string {
  return `<p class="coming-soon">${text}</p>`;
}
