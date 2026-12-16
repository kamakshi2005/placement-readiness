import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Button, Card, Notice } from './ui/index.jsx';

// Phase 7 (D3): start an aptitude session. The engine picks topics (weakest first, blocks of up to 3) unless the
// student picks one topic. Timer off by default.
export default function StartAptitude() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [topics, setTopics] = useState([]);
  const [current, setCurrent] = useState(undefined);
  const [length, setLength] = useState(15);
  const [focus, setFocus] = useState(params.get('topic') || '');
  const [timer, setTimer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/aptitude/topics').then((d) => setTopics(d.topics)).catch((e) => setError(e.message));
    api('/aptitude/sessions/current').then((d) => setCurrent(d.session)).catch(() => setCurrent(null));
  }, []);

  async function start() {
    setBusy(true);
    setError('');
    try {
      const s = await api('/aptitude/sessions', { method: 'POST', body: { length, timer, focus: focus || null } });
      navigate(`/aptitude/${s._id}`);
    } catch (e) {
      if (e.status === 409 && e.data?.sessionId) return navigate(`/aptitude/${e.data.sessionId}`);
      setError(e.message);
      setBusy(false);
    }
  }

  if (current)
    return (
      <Notice className="flex flex-wrap items-center justify-between gap-3">
        <span>
          You have an aptitude session in progress ({current.answered} of {current.total} answered).
        </span>
        <Button to={`/aptitude/${current._id}`} variant="outline" size="sm">
          Continue it
        </Button>
      </Notice>
    );

  const radio = 'flex cursor-pointer items-center gap-2 rounded-btn border px-3 py-2 text-sm';
  return (
    <Card className="flex flex-col gap-4">
      <h3 className="text-lg">Start a session</h3>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-masala">Length</legend>
        <div className="flex flex-wrap gap-2">
          {[5, 10, 15].map((n) => (
            <label key={n} className={`${radio} ${length === n ? 'border-masala bg-flour' : 'border-line'}`}>
              <input type="radio" name="length" checked={length === n} onChange={() => setLength(n)} className="accent-masala" />
              {n} questions <span className="text-ash">(~{Math.round(n * 1.3)} min)</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-masala">
        Topics
        <select value={focus} onChange={(e) => setFocus(e.target.value)} className="rounded-btn border border-mocha bg-white px-3 py-2.5 font-normal text-ink">
          <option value="">Let us choose (recommended): your weakest topics first</option>
          {topics.map((t) => (
            <option key={t.id} value={t.id}>
              Only {t.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={timer} onChange={(e) => setTimer(e.target.checked)} className="accent-masala" />
        Timer: 60 / 90 / 120 seconds per question (easy / medium / hard). Off is fine for learning.
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <Button variant="outline" onClick={start} disabled={busy || current === undefined} className="self-start">
        {busy ? 'Starting…' : 'Start aptitude practice'}
      </Button>
    </Card>
  );
}
