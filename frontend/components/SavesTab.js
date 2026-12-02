// Saved files: every model this user saved from Moorhen to the server.
import React, { useEffect, useState } from 'react';
import manifest from '../../module.manifest.json';
import { tableStyle, thStyle, tdStyle, textStyle, errorStyle, humanSize, errorText } from './styles';

const ID = manifest.id;

function SavesTab({ coreApi }) {
  const { api, useSortedRows, usePageState, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = usePageState(`${ID}.saves.filter`, '', v => typeof v === 'string');

  useEffect(() => {
    api.get(`/${ID}/saves`).then(res => setRows(res.data)).catch(err => setError(errorText(err)));
  }, [api]);

  const needle = filter.trim().toLowerCase();
  const shown = (rows || []).filter(r => !needle || r.path.toLowerCase().includes(needle));
  const table = useSortedRows(shown, {
    name: { value: r => r.name, type: 'text' },
    folder: { value: r => r.path.slice(0, r.path.length - r.name.length - 1), type: 'text' },
    size: { value: r => r.size, type: 'number' },
    build: { value: r => r.channel, type: 'text' },
    saved: { value: r => r.createdAt, type: 'date' }
  }, { rememberAs: `${ID}.saves.table`, defaultSort: { column: 'saved', direction: 'desc' } });

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!rows) return <div>Loading...</div>;

  return (
    <div>
      <p style={textStyle}>Models you saved from Moorhen to the server. Each save is a new file; nothing is ever replaced.</p>
      <input
        type="search"
        aria-label="Filter saved files"
        placeholder="Filter by name or folder"
        value={filter}
        onChange={e => setFilter(e.target.value)}
        style={{ fontSize: '13px', padding: '4px 6px', marginBottom: '10px', width: '280px' }}
      />
      <table style={tableStyle}>
        <thead>
          <tr>
            <SortHeader table={table} column="name" style={thStyle}>File</SortHeader>
            <SortHeader table={table} column="folder" style={thStyle}>Folder</SortHeader>
            <SortHeader table={table} column="size" style={thStyle}>Size</SortHeader>
            <SortHeader table={table} column="build" style={thStyle}>Build</SortHeader>
            <SortHeader table={table} column="saved" style={thStyle}>Saved</SortHeader>
          </tr>
        </thead>
        <tbody>
          {table.rows.length === 0 && <tr><td style={tdStyle} colSpan={5}>No saved files.</td></tr>}
          {table.rows.map(r => (
            <tr key={r.id}>
              <td style={tdStyle}>{r.name}</td>
              <td style={{ ...tdStyle, wordBreak: 'break-all' }}>{r.path.slice(0, r.path.length - r.name.length - 1)}</td>
              <td style={tdStyle}>{humanSize(r.size)}</td>
              <td style={tdStyle}>{r.channel === 'dev' ? 'Dev' : 'Stable'}</td>
              <td style={tdStyle}>{dates ? dates.formatDateTime(r.createdAt) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default SavesTab;
