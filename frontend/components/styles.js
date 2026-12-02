// Shared inline styles, matching core's own pages (docs/MFF-Core_module-ui-guide.md).
export const tabBarStyle = {
  display: 'flex',
  borderBottom: '1px solid #dee2e6',
  marginBottom: '20px',
  backgroundColor: '#f8f9fa'
};

export function tabStyle(isActive) {
  return {
    padding: '10px 20px',
    cursor: 'pointer',
    backgroundColor: isActive ? '#ffffff' : 'transparent',
    borderBottom: isActive ? '2px solid #007bff' : 'none',
    fontWeight: isActive ? 'bold' : 'normal',
    border: isActive ? '1px solid #dee2e6' : 'none',
    fontSize: '13px'
  };
}

export const panelStyle = {
  backgroundColor: '#ffffff',
  padding: '20px',
  border: '1px solid #dee2e6',
  borderRadius: '0 0 4px 4px'
};

export const tableStyle = { width: '100%', borderCollapse: 'collapse', fontSize: '13px' };
export const thStyle = { padding: '8px 12px', textAlign: 'left', backgroundColor: '#f8f9fa', borderBottom: '1px solid #ddd', whiteSpace: 'nowrap' };
export const tdStyle = { padding: '8px 12px', borderBottom: '1px solid #eee', verticalAlign: 'top' };
export const textStyle = { color: '#666', fontSize: '14px' };
export const buttonStyle = { padding: '5px 12px', fontSize: '13px', borderRadius: '4px', border: '1px solid #007bff', backgroundColor: '#007bff', color: '#fff', cursor: 'pointer' };
export const secondaryButtonStyle = { ...buttonStyle, border: '1px solid #6c757d', backgroundColor: '#fff', color: '#333' };
export const linkButtonStyle = { border: 'none', background: 'none', color: '#007bff', cursor: 'pointer', padding: 0, fontSize: '13px' };
export const warnStyle = { padding: '10px 14px', border: '1px solid #ffc107', backgroundColor: '#fff3cd', color: '#856404', borderRadius: '4px', fontSize: '13px', marginBottom: '12px' };
export const errorStyle = { color: '#dc3545', fontSize: '13px' };
export const labelStyle = { fontSize: '13px', marginRight: '6px' };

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
