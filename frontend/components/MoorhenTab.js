// Moorhen tab: the project tabs (core's ProjectTabs; Science provides the
// projects), and under them Moorhen itself, opened at once in the chosen
// project and filling the tab. Nothing else.
//
// Moorhen runs on MFF's own address (the module's /viewer route), signed in
// with a one-use link this page asks the backend for. Inside this page it
// needs a browser with Document-Isolation-Policy (Chromium-based); elsewhere
// the frame tells this page, which then says so in one line. Moorhen opens
// only inside this page, never in a tab of its own.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import manifest from '../../module.manifest.json';
import { C, errorStyle, errorText } from './styles';

const ID = manifest.id;
export const BUILD_KEY = `${ID}.settings.build`;
const UNSUPPORTED = 'This browser cannot run Moorhen inside MFF. Use Chrome, Edge or another Chromium-based browser.';

// The Moorhen session kept in the project (see viewer/boot.js): the frame
// sends it here when it starts, after each change and when Moorhen loses
// focus, and this page stores it. It works
// after this tab is left too: switching MFF tabs removes the frame at once,
// but this page and its requests stay. One upload at a time, the newest
// waiting; nothing is sent twice.
function sessionKeeper(api) {
  let pending = null;
  let lastSent = '';
  let sending = false;
  let onError = () => undefined;
  const send = () => {
    if (sending || !pending) return;
    const p = pending;
    pending = null;
    const sig = `${p.projectId}:${p.data}`;
    if (sig === lastSent) return;
    sending = true;
    api.put(`/${ID}/session?projectId=${encodeURIComponent(p.projectId)}`, JSON.stringify(p), { headers: { 'Content-Type': 'application/octet-stream' } })
      .then(() => { lastSent = sig; })
      .catch(err => onError(`Your Moorhen session could not be kept in the project: ${errorText(err)}`))
      .finally(() => { sending = false; send(); });
  };
  return {
    hold: (projectId, s) => { pending = { projectId, data: s.data, molNames: s.molNames, mapNames: s.mapNames, mtzNames: s.mtzNames }; },
    store: send,
    setOnError: fn => { onError = fn; }
  };
}

// Core's theme variables (core v0.1.275) the Moorhen page uses. The page is
// isolated in its own document, so it gets their values by message.
const THEME_VARS = ['--brand', '--on-chrome', '--danger', '--ink', '--ink-muted', '--surface', '--surface-alt', '--surface-hover', '--line'];

function themeMessage() {
  const cs = getComputedStyle(document.documentElement);
  const vars = {};
  THEME_VARS.forEach(v => {
    const value = cs.getPropertyValue(v).trim();
    if (value) vars[v] = value;
  });
  return { type: 'moorhen-theme', vars, mode: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light' };
}

const PAGE_TIMEOUT_MS = 20000;
const MIN_HEIGHT = 360;

// The frame fills the area it scrolls in (core's #root since core v0.1.321,
// else the window) from where it starts down to the bottom, so it fits
// whatever core shows above it (bars, or Focus mode with none) and beside it
// (the docked help panel). Scrolling is taken out, so a scrolled page does not
// change the size. Measured again on resize, on scroll (capture) and whenever
// the page around it changes.
function scrollArea(el) {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === 'auto' || oy === 'scroll') return p;
  }
  return null;
}

function useFillHeight() {
  const ref = useRef(null);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const area = scrollArea(el);
        // the area's visible box, and the frame's top inside its content
        const areaTop = area ? area.getBoundingClientRect().top + area.clientTop : 0;
        const areaHeight = area ? area.clientHeight : window.innerHeight;
        const scrolled = area ? area.scrollTop : window.scrollY;
        const top = el.getBoundingClientRect().top - areaTop + scrolled;
        setHeight(Math.max(MIN_HEIGHT, Math.floor(areaHeight - top)));
      });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(document.body);
    const mo = new MutationObserver(measure);
    mo.observe(document.documentElement, { attributes: true, childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      if (ro) ro.disconnect();
      mo.disconnect();
    };
  }, []);
  return [ref, height];
}
const START_TIMEOUT_MS = 180000;

// One line under the project tabs while Moorhen starts: each step, or the
// error in plain words. It disappears once Moorhen is ready.
function MoorhenFrame({ coreApi, status, projectId, openId }) {
  const { api, usePageState } = coreApi;
  const useHoldReload = typeof coreApi.useHoldReload === 'function' ? coreApi.useHoldReload : () => undefined;
  const [build] = usePageState(BUILD_KEY, '', ['', 'stable', 'dev']);
  const [url, setUrl] = useState('');
  const [unsupported, setUnsupported] = useState(false);
  const [step, setStep] = useState({ text: '', error: false });
  const [ready, setReady] = useState(false);
  const requested = useRef('');
  const heard = useRef(false);
  const frameRef = useRef(null);
  const channel = build || status.defaultChannel;
  const origin = window.location.origin;
  const [fillRef, fillHeight] = useFillHeight();
  const keeper = useRef(null);
  if (!keeper.current) keeper.current = sessionKeeper(api);
  const openedIn = useRef(projectId);

  // Core reloads the page after an update (core v0.1.342: silently, once no
  // hold is left). Moorhen's session is saved after every change and comes
  // back on the next open, so the reload is held only while a change is not
  // yet on its way to the server; the upload itself goes through core's API
  // client, which core already waits for.
  const [unsaved, setUnsaved] = useState(false);
  useHoldReload(!!url && unsaved, 'Moorhen has a change not yet kept in the project.');

  useEffect(() => {
    const key = `${projectId}:${channel}:${openId}`;
    if (requested.current === key) return;
    requested.current = key;
    keeper.current.store();
    openedIn.current = projectId;
    setUrl('');
    setUnsupported(false);
    setUnsaved(false);
    setReady(false);
    heard.current = false;
    setStep({ text: `Asking the server to open Moorhen (${channel}) in this project…`, error: false });
    api.post(`/${ID}/open`, { channel, projectId, openId })
      .then(res => {
        setStep({ text: 'Loading the Moorhen page…', error: false });
        setUrl(res.data.url);
      })
      .catch(err => setStep({ text: `The server did not open Moorhen: ${errorText(err)}`, error: true }));
  }, [api, projectId, channel, openId, origin]);

  // Nothing heard from the page in time, or Moorhen never ready.
  useEffect(() => {
    if (!url || ready) return undefined;
    const t1 = setTimeout(() => {
      if (!heard.current) setStep({ text: `The Moorhen page did not start within ${PAGE_TIMEOUT_MS / 1000} s (it failed to load: see the browser console).`, error: true });
    }, PAGE_TIMEOUT_MS);
    const t2 = setTimeout(() => {
      setStep(prev => (prev.error ? prev : { text: `Moorhen is still not ready after ${START_TIMEOUT_MS / 60000} minutes. Last step: ${prev.text}`, error: true }));
    }, START_TIMEOUT_MS);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [url, ready, origin]);

  const sendTheme = useCallback(() => {
    const win = frameRef.current && frameRef.current.contentWindow;
    if (win) win.postMessage(themeMessage(), origin);
  }, [origin]);

  // Light/dark switched in core while Moorhen is open.
  useEffect(() => {
    if (!url) return undefined;
    const mo = new MutationObserver(sendTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
    return () => mo.disconnect();
  }, [url, sendTheme]);

  const onMessage = useCallback(event => {
    if (event.origin !== origin) return;
    const d = event.data;
    if (!d || typeof d !== 'object') return;
    if (frameRef.current && event.source === frameRef.current.contentWindow) {
      if (d.type === 'moorhen-session' && typeof d.data === 'string') {
        keeper.current.hold(openedIn.current, d);
        keeper.current.store();
        return;
      }
      if (d.type === 'moorhen-unsaved') {
        setUnsaved(!!d.unsaved);
        return;
      }
      if (d.type === 'moorhen-leaving') {
        keeper.current.store();
        return;
      }
    }
    if (d.type === 'moorhen-unsupported') {
      setUnsupported(true);
      return;
    }
    if (d.type === 'moorhen-progress' && typeof d.text === 'string') {
      if (!heard.current) sendTheme();
      heard.current = true;
      if (d.step === 'ready') {
        setReady(true);
        setStep({ text: '', error: false });
      } else {
        setStep({ text: d.text.slice(0, 500), error: !!d.error });
      }
    }
  }, [origin, sendTheme]);
  useEffect(() => {
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onMessage]);

  // Leaving: this tab closes (another MFF tab or module), or the browser tab
  // is hidden. Store what the frame last sent.
  useEffect(() => {
    const k = keeper.current;
    let mounted = true;
    k.setOnError(text => { if (mounted) setStep({ text, error: true }); });
    const onHide = () => { if (document.visibilityState === 'hidden') k.store(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', k.store);
    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', k.store);
      k.store();
    };
  }, []);

  if (unsupported) {
    return <div role="alert" style={{ fontSize: '14px', padding: '8px', color: C.danger }}>{UNSUPPORTED}</div>;
  }
  return (
    <div>
      {step.text && (
        <div role="status" aria-live="polite" style={{ fontSize: '13px', padding: '4px 8px', color: step.error ? C.danger : C.inkMuted }}>
          {step.text}
        </div>
      )}
      <div ref={fillRef} style={{ height: url ? `${fillHeight}px` : 0 }}>
        {url && (
          <iframe
            key={url}
            ref={frameRef}
            title="Moorhen"
            src={url}
            onLoad={() => setStep(prev => (heard.current || prev.error ? prev : { text: 'Moorhen page received, starting…', error: false }))}
            allow="cross-origin-isolated; fullscreen; clipboard-read; clipboard-write"
            style={{ display: 'block', width: '100%', height: '100%', border: 'none' }}
          />
        )}
      </div>
    </div>
  );
}

// The project is kept by this page (page state) and given to ProjectTabs, so
// that another module's "open in Moorhen" button can choose it too.
//
// That button sends the model contents to the server and goes to
// /moorhen?open=<id>: the project of the waiting models is chosen here, the id
// is taken out of the address and handed to the Moorhen window.
function MoorhenTab({ coreApi }) {
  const { api, usePageState } = coreApi;
  const { ProjectTabs } = coreApi.ui;
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [chosen, setChosen] = usePageState(`${ID}.viewer.project`, 0, v => Number.isInteger(v) && v >= 0);
  const [params, setParams] = useSearchParams();
  const openParam = params.get('open') || '';
  const [request, setRequest] = useState(null);
  const [openError, setOpenError] = useState('');

  useEffect(() => {
    api.get(`/${ID}/status`).then(res => setStatus(res.data)).catch(err => setError(errorText(err)));
  }, [api]);

  useEffect(() => {
    if (!openParam) return;
    setOpenError('');
    api.get(`/${ID}/open-files/${encodeURIComponent(openParam)}`)
      .then(res => {
        if (res.data.projectId) setChosen(res.data.projectId);
        setRequest({ id: openParam, projectId: res.data.projectId });
      })
      .catch(err => setOpenError(errorText(err)))
      .finally(() => setParams(p => {
        const next = new URLSearchParams(p);
        next.delete('open');
        return next;
      }, { replace: true }));
  }, [api, openParam, setChosen, setParams]);

  if (error) return <div style={{ ...errorStyle, padding: '8px' }}>{error}</div>;
  if (!status || openParam) return <div style={{ padding: '8px' }}>Loading…</div>;

  return (
    <>
      {openError && <div role="alert" style={{ ...errorStyle, padding: '4px 8px' }}>{openError}</div>}
      <ProjectTabs
        rememberAs={`${ID}.viewer`}
        moduleId={ID}
        value={chosen || undefined}
        onChange={id => { if (id && id !== chosen) setChosen(id); }}
      >
        {selection => {
          if (!selection.ready) return null;
          if (!selection.projectId) return <div style={{ fontSize: '13px', color: C.inkMuted, padding: '8px' }}>Choose a project above to open Moorhen in it.</div>;
          const openId = request && (!request.projectId || request.projectId === selection.projectId) ? request.id : '';
          return <MoorhenFrame coreApi={coreApi} status={status} projectId={selection.projectId} openId={openId} />;
        }}
      </ProjectTabs>
    </>
  );
}

export default MoorhenTab;
