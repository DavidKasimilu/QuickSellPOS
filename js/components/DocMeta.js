// Small "document header" block for detail modals (number, date, who, notes, totals).
// Values are HTML-escaped; empty values are skipped.
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function docMeta(pairs) {
  const cells = pairs
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([label, v]) => `
      <div>
        <div style="font-size:0.7rem; text-transform:uppercase; letter-spacing:0.04em; color:var(--text-muted);">${esc(label)}</div>
        <div style="font-size:0.875rem; font-weight:600; color:var(--text-main);">${esc(v)}</div>
      </div>`)
    .join('');
  return `<div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:12px; padding:12px; background:var(--teal-50); border-radius:6px;">${cells}</div>`;
}

export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString() : '');
export const sum = (arr, fn) => (arr || []).reduce((t, x) => t + (Number(fn(x)) || 0), 0);
