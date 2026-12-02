// Moorhen tab: pick the build (Stable / Dev), optionally pick server files to
// open, and open Moorhen inside this page or in its own browser tab.
//
// Moorhen itself runs on core's apps origin (a separate address), signed in
// with a one-use link this page asks the backend for. Inside this page it
// needs a browser that supports Document-Isolation-Policy (Chromium-based
// browsers); elsewhere the frame says so and offers its own tab.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import manifest from '../../module.manifest.json';
import {
  tableStyle, thStyle, tdStyle, textStyle, buttonStyle, secondaryButtonStyle, linkButtonStyle,
  warnStyle, errorStyle, labelStyle, humanSize, errorText
} from './styles';

const ID = manifest.id;

function ViewerTab({ coreApi }) {
  const { api, usePageState, useSortedRows, dates } = coreApi;
  const { SortHeader } = coreApi.ui;
  const useHoldReload = typeof coreApi.useHoldReload === 'function' ? coreApi.useHoldReload : () => undefined;

  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [channel, setChannel] = usePageState(`${ID}.viewer.channel`, '', ['', 'stable', 'dev']);
  const [display, setDisplay] = usePageState(`${ID}.viewer.display`, 'page', ['page', 'tab']);
  const [open, setOpen] = usePageState(`${ID}.viewer.open`, false, v => typeof v === 'boolean');
  const [folder, setFolder] = usePageState(`${ID}.viewer.folder`, null, v => v === null || (v && typeof v.root === 'string' && typeof v.path === 'string'));
  const [selection, setSelection] = usePageState(`${ID}.viewer.selection`, [], v => Array.isArray(v));
  const [showFiles, setShowFiles] = usePageState(`${ID}.viewer.showFiles`, true, v => typeof v === 'boolean');
  const [listing, setListing] = useState(null);
  const [listingError, setListingError] = useState('');
  const [frameUrl, setFrameUrl] = useState('');
  const [openError, setOpenError] = useState('');
  const [opening, setOpening] = useState(false);
  const autoOpened = useRef(false);

  const rows = listing ? listing.entries : [];
  const table = useSortedRows(rows, {
    name: { value: r => r.name, type: 'text' },
    type: { value: r => (r.type === 'folder' ? 'folder' : r.kind), type: 'text' },
    size: { value: r => r.size, type: 'number' },
    modified: { value: r => r.modified, type: 'date' }
  }, { rememberAs: `${ID}.viewer.files`, defaultSort: { column: 'name', direction: 'asc' } });

  useHoldReload(open && display === 'page' && !!frameUrl, 'Moorhen is open in this page: reloading would lose unsaved work in it.');

  useEffect(() => {
    api.get(`/${ID}/status`)
      .then(res => setStatus(res.data))
      .catch(err => setStatusError(errorText(err)));
  }, [api]);

  const effectiveChannel = channel || (status ? status.defaultChannel : 'stable');
  const roots = status ? status.roots : [];
  const currentFolder = folder && roots.some(r => r.key === folder.root) ? folder : (roots[0] ? { root: roots[0].key, path: '' } : null);

  const loadListing = useCallback((f) => {
    if (!f) return;
    setListingError('');
    api.get(`/${ID}/browse`, { params: { root: f.root, path: f.path } })
      .then(res => setListing(res.data))
      .catch(err => {
        setListing(null);
        setListingError(errorText(err));
      });
  }, [api]);

  const folderKey = currentFolder ? `${currentFolder.root}:${currentFolder.path}` : '';
  useEffect(() => {
    if (status && currentFolder && showFiles) loadListing(currentFolder);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, folderKey, showFiles, loadListing]);

  const requestViewer = useCallback(async () => {
    const res = await api.post(`/${ID}/open`, { channel: effectiveChannel, files: selection });
    return res.data.url;
  }, [api, effectiveChannel, selection]);

  const openInPage = useCallback(async () => {
    setOpenError('');
    setOpening(true);
    try {
      const url = await requestViewer();
      setFrameUrl(url);
      setOpen(true);
    } catch (err) {
      setOpenError(errorText(err));
      setOpen(false);
    } finally {
      setOpening(false);
    }
  }, [requestViewer, setOpen]);

  const openInTab = useCallback(async () => {
    setOpenError('');
    // Open the window inside the click, before any await (popup blockers).
    const win = window.open('', '_blank');
    try {
      const url = await requestViewer();
      if (win) win.location.href = url;
      else setOpenError('The browser blocked the new tab. Allow pop-ups for MFF, or open Moorhen in this page.');
    } catch (err) {
      if (win) win.close();
      setOpenError(errorText(err));
    }
  }, [requestViewer]);

  // Came back to the page with Moorhen open before: open it again (a fresh
  // Moorhen; what was loaded in the old one is not kept by the browser).
  useEffect(() => {
    if (!status || autoOpened.current) return;
    autoOpened.current = true;
    if (open && display === 'page' && status.appsOrigin) openInPage();
  }, [status, open, display, openInPage]);

  const closeViewer = () => {
    setFrameUrl('');
    setOpen(false);
  };

  const isSelected = (root, p) => selection.some(s => s.root === root && s.path === p);
  const toggleSelected = (root, p) => {
    setSelection(prev => (prev.some(s => s.root === root && s.path === p)
      ? prev.filter(s => !(s.root === root && s.path === p))
      : [...prev, { root, path: p }].slice(0, 50)));
  };
  const goTo = (root, p) => setFolder({ root, path: p });

  if (statusError) return <div style={errorStyle}>{statusError}</div>;
  if (!status) return <div>Loading...</div>;

  const channelOptions = status.channels.filter(c => c.installed);
  const crumbs = currentFolder && currentFolder.path ? currentFolder.path.split('/') : [];
  const rootLabel = currentFolder ? (roots.find(r => r.key === currentFolder.root) || {}).label : '';

  return (
    <div>
      {!status.appsOrigin && (
        <div style={warnStyle}>
          Moorhen needs MFF's second address for applications (APPS_ORIGIN and APPS_BACKEND_PORT in core's settings), which is not set up on this server. Ask an administrator.
        </div>
      )}
      {!status.unixName && (
        <div style={warnStyle}>
          Your MFF account is not linked to a Unix account, so you cannot browse server folders. An administrator links it in Moorhen's Settings. You can still open files from your computer inside Moorhen.
        </div>
      )}
      {status.unixName && !status.unixAccountFound && (
        <div style={warnStyle}>Your MFF account is linked to Unix account "{status.unixName}", which this server does not know. Ask an administrator.</div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '14px', marginBottom: '12px' }}>
        <span>
          <label htmlFor="moorhen-channel" style={labelStyle}>Moorhen build</label>
          <select id="moorhen-channel" value={channel} onChange={e => setChannel(e.target.value)} style={{ fontSize: '13px' }}>
            <option value="">Default ({(status.channels.find(c => c.key === status.defaultChannel) || {}).label || status.defaultChannel})</option>
            {channelOptions.map(c => <option key={c.key} value={c.key}>{c.label} ({c.version})</option>)}
          </select>
        </span>
        <span>
          <label htmlFor="moorhen-display" style={labelStyle}>Open</label>
          <select id="moorhen-display" value={display} onChange={e => setDisplay(e.target.value)} style={{ fontSize: '13px' }}>
            <option value="page">in this page</option>
            <option value="tab">in its own browser tab</option>
          </select>
        </span>
        <button
          type="button"
          style={buttonStyle}
          disabled={!status.appsOrigin || opening}
          onClick={display === 'page' ? openInPage : openInTab}
        >
          {opening ? 'Opening…' : `Open Moorhen${selection.length ? ` with ${selection.length} file${selection.length > 1 ? 's' : ''}` : ''}`}
        </button>
        {open && display === 'page' && frameUrl && (
          <button type="button" style={secondaryButtonStyle} onClick={closeViewer}>Close Moorhen</button>
        )}
        {status.roots.length > 0 && (
          <button type="button" style={linkButtonStyle} onClick={() => setShowFiles(!showFiles)} aria-expanded={showFiles}>
            {showFiles ? 'Hide server files' : 'Choose server files to open'}
          </button>
        )}
      </div>
      {openError && <div style={{ ...errorStyle, marginBottom: '10px' }}>{openError}</div>}

      {showFiles && currentFolder && (
        <div style={{ marginBottom: '14px' }}>
          <p style={textStyle}>
            Server folders you may browse: {roots.map(r => r.label).join(', ')}. What you can open is what your Unix account{status.unixName ? ` (${status.unixName})` : ''} may read. Inside Moorhen, "Server files" opens more, and "Save to server" saves a model as a new file.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '8px', fontSize: '13px' }}>
            <select aria-label="Server folder" value={currentFolder.root} onChange={e => goTo(e.target.value, '')} style={{ fontSize: '13px' }}>
              {roots.map(r => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
            <button type="button" style={linkButtonStyle} onClick={() => goTo(currentFolder.root, '')}>{rootLabel}</button>
            {crumbs.map((c, i) => (
              <span key={`${i}-${c}`}>/ <button type="button" style={linkButtonStyle} onClick={() => goTo(currentFolder.root, crumbs.slice(0, i + 1).join('/'))}>{c}</button></span>
            ))}
            {selection.length > 0 && (
              <span style={{ marginLeft: 'auto' }}>
                {selection.length} selected <button type="button" style={linkButtonStyle} onClick={() => setSelection([])}>clear</button>
              </span>
            )}
          </div>
          {listingError && <div style={errorStyle}>{listingError}</div>}
          {listing && (
            <div style={{ maxHeight: '320px', overflow: 'auto', border: '1px solid #dee2e6', borderRadius: '4px' }}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, width: '30px' }}><span style={{ position: 'absolute', left: '-9999px' }}>Select</span></th>
                    <SortHeader table={table} column="name" style={thStyle}>Name</SortHeader>
                    <SortHeader table={table} column="type" style={thStyle}>Type</SortHeader>
                    <SortHeader table={table} column="size" style={thStyle}>Size</SortHeader>
                    <SortHeader table={table} column="modified" style={thStyle}>Modified</SortHeader>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.length === 0 && (
                    <tr><td style={tdStyle} colSpan={5}>No folders or Moorhen files here.</td></tr>
                  )}
                  {table.rows.map(r => {
                    const p = listing.path ? `${listing.path}/${r.name}` : r.name;
                    const locked = !r.readable;
                    return (
                      <tr key={r.name} style={locked ? { color: '#999' } : undefined} title={locked ? 'Your Unix account may not open this' : undefined}>
                        <td style={tdStyle}>
                          {r.type === 'file' && (
                            <input
                              type="checkbox"
                              aria-label={`Open ${r.name} in Moorhen`}
                              disabled={locked}
                              checked={isSelected(listing.root, p)}
                              onChange={() => toggleSelected(listing.root, p)}
                            />
                          )}
                        </td>
                        <td style={tdStyle}>
                          {r.type === 'folder' && !locked
                            ? <button type="button" style={linkButtonStyle} onClick={() => goTo(listing.root, p)}>📁 {r.name}</button>
                            : <span>{r.type === 'folder' ? '📁 ' : ''}{r.name}</span>}
                        </td>
                        <td style={tdStyle}>{r.type === 'folder' ? 'folder' : r.kind}</td>
                        <td style={tdStyle}>{humanSize(r.size)}</td>
                        <td style={tdStyle}>{dates ? dates.formatDateTime(r.modified) : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {listing.truncated && <p style={textStyle}>Only the first 2000 entries are shown.</p>}
            </div>
          )}
        </div>
      )}

      {open && display === 'page' && frameUrl && (
        <iframe
          title="Moorhen"
          src={frameUrl}
          allow="cross-origin-isolated; fullscreen; clipboard-write"
          style={{ width: '100%', height: 'calc(100vh - 160px)', minHeight: '520px', border: '1px solid #dee2e6', borderRadius: '4px' }}
        />
      )}
    </div>
  );
}

export default ViewerTab;
