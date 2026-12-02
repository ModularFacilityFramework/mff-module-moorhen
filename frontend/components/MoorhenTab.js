// Moorhen tab: the project tabs (core's ProjectTabs; Science provides the
// projects), and under them Moorhen itself, opened at once in the chosen
// project and filling the tab. Nothing else.
//
// Moorhen runs on core's apps origin (a separate address), signed in with a
// one-use link this page asks the backend for. Inside this page it needs a
// browser with Document-Isolation-Policy (Chromium-based); elsewhere the
// frame tells this page, which then shows one line: a link to its own tab.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import manifest from '../../module.manifest.json';
import { errorStyle, errorText } from './styles';

const ID = manifest.id;
export const BUILD_KEY = `${ID}.settings.build`;

function MoorhenFrame({ coreApi, status, projectId }) {
  const { api, usePageState } = coreApi;
  const useHoldReload = typeof coreApi.useHoldReload === 'function' ? coreApi.useHoldReload : () => undefined;
  const [build] = usePageState(BUILD_KEY, '', ['', 'stable', 'dev']);
  const [url, setUrl] = useState('');
  const [ownTab, setOwnTab] = useState('');
  const [error, setError] = useState('');
  const requested = useRef('');
  const channel = build || status.defaultChannel;

  useHoldReload(!!url && !ownTab, 'Moorhen is open: reloading would lose unsaved work in it.');

  useEffect(() => {
    const key = `${projectId}:${channel}`;
    if (requested.current === key) return;
    requested.current = key;
    setUrl('');
    setOwnTab('');
    setError('');
    api.post(`/${ID}/open`, { channel, projectId })
      .then(res => setUrl(res.data.url))
      .catch(err => setError(errorText(err)));
  }, [api, projectId, channel]);

  const onMessage = useCallback(event => {
    if (event.origin !== status.appsOrigin) return;
    const d = event.data;
    if (d && d.type === 'moorhen-needs-own-tab' && typeof d.url === 'string' && d.url.startsWith(`${status.appsOrigin}/`)) {
      setOwnTab(d.url);
    }
  }, [status.appsOrigin]);
  useEffect(() => {
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onMessage]);

  if (error) return <div style={errorStyle}>{error}</div>;
  if (ownTab) {
    return (
      <div style={{ fontSize: '14px', padding: '8px 0' }}>
        <a href={ownTab} target="_blank" rel="noopener noreferrer" style={{ color: '#007bff' }}>Open Moorhen in its own tab</a>
      </div>
    );
  }
  if (!url) return <div>Loading Moorhen…</div>;
  return (
    <iframe
      key={url}
      title="Moorhen"
      src={url}
      allow="cross-origin-isolated; fullscreen; clipboard-read; clipboard-write"
      style={{ display: 'block', width: '100%', height: 'calc(100vh - 200px)', minHeight: '520px', border: '1px solid #dee2e6', borderRadius: '4px' }}
    />
  );
}

function MoorhenTab({ coreApi }) {
  const { api } = coreApi;
  const { ProjectTabs } = coreApi.ui;
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/${ID}/status`).then(res => setStatus(res.data)).catch(err => setError(errorText(err)));
  }, [api]);

  if (error) return <div style={errorStyle}>{error}</div>;
  if (!status) return <div>Loading…</div>;
  if (!status.appsOrigin) {
    return <div style={errorStyle}>Moorhen needs MFF's second address for applications (APPS_ORIGIN), which is not set up on this server.</div>;
  }

  return (
    <ProjectTabs rememberAs={`${ID}.viewer`} moduleId={ID}>
      {selection => {
        if (!selection.ready) return null;
        if (!selection.projectId) return null;
        return <MoorhenFrame coreApi={coreApi} status={status} projectId={selection.projectId} />;
      }}
    </ProjectTabs>
  );
}

export default MoorhenTab;
