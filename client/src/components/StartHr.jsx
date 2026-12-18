import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Button, Card, Notice } from './ui/index.jsx';

// Phase 9: start an HR practice session (typed answers). Length 5 / 8, optional company name (this session only),
// optional 3-minute clock (off by default: answers are typed).
export default function StartHr({ status }) {
  const navigate = useNavigate();
  const [length, setLength] = useState(status?.sessionLengths?.[0] || 5);
  const [company, setCompany] = useState('');
  const [timed, setTimed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function start() {
    setBusy(true);
    setError('');
    try {
      const r = await api('/interviews', { method: 'POST', body: { mode: 'hr', length, company: company.trim() || undefined, timed } });
      navigate(`/interview/${r.session._id}`);
    } catch (e) {
      if (e.status === 409 && e.data?.sessionId) return navigate(`/interview/${e.data.sessionId}`);
      setError(e.message);
      setBusy(false);
    }
  }

  if (!status) return null;
  if (!status.open)
    return (
      <Notice>
        HR practice opens soon: its guides and questions are being reviewed first.
      </Notice>
    );

  const radio = 'flex cursor-pointer items-center gap-2 rounded-btn border px-3 py-2 text-sm';
  return (
    <Card className="flex flex-col gap-4">
      <h3 className="text-lg">Start HR practice</h3>
      {status.practiceOnly && (
        <p className="text-sm text-ash">
          Practice only for now: every answer gets detailed feedback and a second try, but HR is not counted in your readiness yet. Our check of the
          AI scoring did not pass every test we set in advance, so we don't use these scores as a measurement.
        </p>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium text-masala">Length</legend>
        <div className="flex flex-wrap gap-2">
          {status.sessionLengths.map((n) => (
            <label key={n} className={`${radio} ${length === n ? 'border-masala bg-flour' : 'border-line'}`}>
              <input type="radio" name="hr-length" checked={length === n} onChange={() => setLength(n)} className="accent-masala" />
              {n} questions <span className="text-ash">(~{n * 4} min)</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1.5 text-sm font-medium text-masala">
        Company (optional)
        <input
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          maxLength={60}
          placeholder="e.g. the company whose drive is coming up"
          className="rounded-btn border border-mocha bg-white px-3 py-2.5 font-normal text-ink"
        />
        <span className="text-xs font-normal text-ash">Used for a “Why this company?” question in this session only.</span>
      </label>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} className="accent-masala" />
        3-minute clock per answer. Off is fine: you are typing, not speaking.
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <Button variant="outline" onClick={start} disabled={busy} className="self-start">
        {busy ? 'Starting…' : 'Start HR practice'}
      </Button>
    </Card>
  );
}
