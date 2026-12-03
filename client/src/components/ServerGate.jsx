import { useEffect, useState } from 'react';
import { onServerWaking } from '../lib/api.js';

// Phase 6: the free server sleeps after ~15 min without visitors and takes ~30–60 s to wake up. Before the app
// loads we ping /api/health; if it is slow, a clear "Waking up the server…" screen with progress is shown
// instead of errors. Requests that hit a sleeping server later (api.js retries them) show the same screen.
const EXPECTED_S = 60;

async function healthy() {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15_000);
    const r = await fetch('/api/health', {
      signal: ctrl.signal,
      cache: 'no-store',
    });
    clearTimeout(t);
    if (!r.ok) return false;
    const body = await r.json().catch(() => ({}));
    return body.status === 'ok' && body.database === 'connected';
  } catch {
    return false;
  }
}

function WakingScreen({ seconds, failed, onRetry }) {
  const progress = Math.min(95, Math.round((seconds / EXPECTED_S) * 100));
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm" role="status" aria-live="polite">
        <h1 className="text-lg font-semibold text-slate-900">{failed ? 'The server did not wake up' : 'Waking up the server…'}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {failed
            ? 'It is taking much longer than usual. The host or the database may be down; please try again in a minute.'
            : 'This demo runs on a free server that sleeps when nobody uses it. Starting it takes about a minute, only for the first visit.'}
        </p>
        {!failed && (
          <>
            <div className="mt-4 h-2 overflow-hidden rounded bg-slate-100">
              <div className="h-full rounded bg-slate-700 transition-all duration-1000" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-2 text-xs tabular-nums text-slate-500">
              {seconds}s · {seconds < EXPECTED_S ? `usually ready within ~${EXPECTED_S}s` : 'almost there, still starting…'}
            </p>
          </>
        )}
        {failed && (
          <button onClick={onRetry} className="mt-4 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
            Try again
          </button>
        )}
      </div>
    </main>
  );
}

export default function ServerGate({ children }) {
  const [state, setState] = useState('checking'); // checking | waking | ready | failed
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [wakingLater, setWakingLater] = useState(false);

  useEffect(() => onServerWaking(setWakingLater), []);

  useEffect(() => {
    let stop = false;
    const started = Date.now();
    // only show the screen if the first ping is slow (a warm server answers in < 1 s)
    const show = setTimeout(() => !stop && setState((s) => (s === 'checking' ? 'waking' : s)), 1200);
    const tick = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    (async () => {
      while (!stop) {
        if (await healthy()) {
          if (!stop) setState('ready');
          break;
        }
        if (Date.now() - started > 3 * 60_000) {
          if (!stop) setState('failed');
          break;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    return () => {
      stop = true;
      clearTimeout(show);
      clearInterval(tick);
    };
  }, [attempt]);

  if (state === 'ready') {
    // a request hit a sleeping server later on: overlay (keeps the page and anything typed in it)
    return (
      <>
        {children}
        {wakingLater && (
          <div className="fixed inset-x-0 top-0 z-50 bg-amber-100 px-4 py-2 text-center text-sm text-amber-900" role="status">
            Waking up the server… (it sleeps when idle; about a minute). Your page stays as it is.
          </div>
        )}
      </>
    );
  }
  if (state === 'checking') return null;
  return (
    <WakingScreen
      seconds={seconds}
      failed={state === 'failed'}
      onRetry={() => {
        setSeconds(0);
        setState('waking');
        setAttempt((a) => a + 1);
      }}
    />
  );
}
