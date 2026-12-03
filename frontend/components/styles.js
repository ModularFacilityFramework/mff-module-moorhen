// Shared inline styles, from core's theme (core v0.1.275; docs/MFF-Core_module-ui-guide.md,
// "Theme and layout" and "Colours"). Colours are core's CSS variables only, so
// dark mode follows core. Each has a CSS system colour after it, used only on
// an older core that has no theme variables.
export const C = {
  brand: 'var(--brand, LinkText)',
  brandLight: 'var(--brand-light, LinkText)',
  onBrand: 'var(--on-chrome, Canvas)',
  danger: 'var(--danger, CanvasText)',
  ink: 'var(--ink, CanvasText)',
  inkMuted: 'var(--ink-muted, GrayText)',
  surface: 'var(--surface, Canvas)',
  surfaceAlt: 'var(--surface-alt, Canvas)',
  surfaceHover: 'var(--surface-hover, Canvas)',
  line: 'var(--line, GrayText)'
};

// Sub-tabs: same rules as core's tab row.
export const tabBarStyle = {
  display: 'flex',
  borderBottom: `1px solid ${C.line}`,
  backgroundColor: C.surfaceAlt
};

export function tabStyle(isActive) {
  return {
    padding: '6px 14px',
    cursor: 'pointer',
    fontSize: '13px',
    color: isActive ? C.brand : C.ink,
    backgroundColor: isActive ? C.surface : 'transparent',
    borderBottom: isActive ? `2px solid ${C.brand}` : '2px solid transparent',
    fontWeight: isActive ? 600 : 'normal'
  };
}

export const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: '13px', color: C.ink };
export const thStyle = { padding: '8px 12px', textAlign: 'left', backgroundColor: C.surfaceAlt, borderBottom: `1px solid ${C.line}`, whiteSpace: 'nowrap' };
export const tdStyle = { padding: '8px 12px', borderBottom: `1px solid ${C.line}`, verticalAlign: 'top' };
export const textStyle = { color: C.inkMuted, fontSize: '14px' };
export const sectionTitleStyle = { fontSize: '14px', fontWeight: 600, color: C.ink, margin: '0 0 8px' };
export const linkStyle = { color: C.brand };
export const buttonStyle = { padding: '5px 12px', fontSize: '13px', borderRadius: '4px', border: `1px solid ${C.brand}`, backgroundColor: C.brand, color: C.onBrand, cursor: 'pointer' };
export const secondaryButtonStyle = { ...buttonStyle, border: `1px solid ${C.line}`, backgroundColor: 'transparent', color: C.ink };
export const errorStyle = { color: C.danger, fontSize: '13px' };
export const labelStyle = { fontSize: '13px', marginRight: '6px', color: C.ink };

export function humanSize(n) {
  if (n === null || n === undefined) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function errorText(err) {
  return (err && err.response && err.response.data && err.response.data.message) || (err && err.message) || 'Request failed';
}
