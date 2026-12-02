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

const PROBE_TIMEOUT_MS = 5000;
const PAGE_TIMEOUT_MS = 20000;
const START_TIMEOUT_MS = 180000;

// One line under the project tabs while Moorhen starts: each step, or the
// error in plain words. It disappears once Moorhen is ready.
function MoorhenFrame({ coreApi, status, projectId }) {
  const { api, usePageState } = coreApi;
  const useHoldReload = typeof coreApi.useHoldReload === 'function' ? coreApi.useHoldReload : () => undefined;
  const [build] = usePageState(BUILD_KEY, '', ['', 'stable', 'dev']);
  const [url, setUrl] = useState('');
  const [ownTab, setOwnTab] = useState('');
  const [step, setStep] = useState({ text: '', error: false });
  const [ready, setReady] = useState(false);
  const requested = useRef('');
  const heard = useRef(false);
  const channel = build || status.defaultChannel;
  const origin = status.appsOrigin;

  useHoldReload(!!url && !ownTab, 'Moorhen is open: reloading would lose unsaved work in it.');

  useEffect(() => {
    const key = `${projectId}:${channel}`;
    if (requested.current === key) return;
    requested.current = key;
    setUrl('');
    setOwnTab('');
    setReady(false);
    heard.current = false;
    setStep({ text: `Asking the server to open Moorhen (${channel}) in this project…`, error: false });
    api.post(`/${ID}/open`, { channel, projectId })
      .then(async res => {
        const frameUrl = res.data.url;
        setStep({ text: `Checking that ${origin} can be reached…`, error: false });
        // Any answer (even a refusal) proves the address can be reached. A
        // network that silently drops the port never answers, so give up
        // after PROBE_TIMEOUT_MS instead of waiting for the browser.
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
        try {
          await fetch(frameUrl.replace(/\/open\?.*$/, '/ping'), { mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: controller.signal });
        } catch (_) {
          setStep({ text: `Cannot reach ${origin} (blocked by a firewall or proxy, or offline). Moorhen runs on that address; ask IT to open it for your network.`, error: true });
          return;
        } finally {
          clearTimeout(timer);
        }
        setStep({ text: `Loading the Moorhen page from ${origin}…`, error: false });
        setUrl(frameUrl);
      })
      .catch(err => setStep({ text: `The server did not open Moorhen: ${errorText(err)}`, error: true }));
  }, [api, projectId, channel, origin]);

  // Nothing heard from the page in time, or Moorhen never ready.
  useEffect(() => {
    if (!url || ready) return undefined;
    const t1 = setTimeout(() => {
      if (!heard.current) setStep({ text: `The Moorhen page from ${origin} did not start within ${PAGE_TIMEOUT_MS / 1000} s (blocked, offline, or it failed to load: see the browser console).`, error: true });
    }, PAGE_TIMEOUT_MS);
    const t2 = setTimeout(() => {
      setStep(prev => (prev.error ? prev : { text: `Moorhen is still not ready after ${START_TIMEOUT_MS / 60000} minutes. Last step: ${prev.text}`, error: true }));
    }, START_TIMEOUT_MS);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [url, ready, origin]);

  const onMessage = useCallback(event => {
    if (event.origin !== origin) return;
    const d = event.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'moorhen-needs-own-tab' && typeof d.url === 'string' && d.url.startsWith(`${origin}/`)) {
      setOwnTab(d.url);
      return;
    }
    if (d.type === 'moorhen-progress' && typeof d.text === 'string') {
      heard.current = true;
      if (d.step === 'ready') {
        setReady(true);
        setStep({ text: '', error: false });
      } else {
        setStep({ text: d.text.slice(0, 500), error: !!d.error });
      }
    }
  }, [origin]);
  useEffect(() => {
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onMessage]);

  if (ownTab) {
    return (
      <div style={{ fontSize: '14px', padding: '8px 0' }}>
        <a href={ownTab} target="_blank" rel="noopener noreferrer" style={{ color: '#007bff' }}>Open Moorhen in its own tab</a>
      </div>
    );
  }
  return (
    <div>
      {step.text && (
        <div role="status" aria-live="polite" style={{ fontSize: '13px', margin: '0 0 6px', color: step.error ? '#dc3545' : '#666' }}>
          {step.text}
        </div>
      )}
      {url && (
        <iframe
          key={url}
          title="Moorhen"
          src={url}
          onLoad={() => setStep(prev => (heard.current || prev.error ? prev : { text: 'Moorhen page received, starting…', error: false }))}
          allow="cross-origin-isolated; fullscreen; clipboard-read; clipboard-write"
          style={{ display: 'block', width: '100%', height: 'calc(100vh - 200px)', minHeight: '520px', border: '1px solid #dee2e6', borderRadius: '4px' }}
        />
      )}
    </div>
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
        if (!selection.projectId) return <div style={{ fontSize: '13px', color: '#666' }}>Choose a project above to open Moorhen in it.</div>;
        return <MoorhenFrame coreApi={coreApi} status={status} projectId={selection.projectId} />;
      }}
    </ProjectTabs>
  );
}

export default MoorhenTab;
