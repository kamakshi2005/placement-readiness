import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

// Phase 9: HR practice on the admin page: counts and mean scores per question only. Answer texts are never listed
// here (HR answers are more personal than technical ones; plan §7).
export default function AdminHr() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/hr/admin').then(setD).catch((e) => setError(e.message));
  }, []);
  if (error) return <p className="text-sm text-error">{error}</p>;
  if (!d) return null;
  return (
    <section className="rounded-card border border-line bg-card p-5">
      <h2 className="text-xl">HR practice</h2>
      <p className="mt-1 text-xs text-ash-page">
        Round {d.open ? 'open' : 'closed (cards and questions not all approved)'} · {d.practiceOnly ? 'practice only (reliability 0)' : 'counted'} · eval {d.eval.prompt}: {d.eval.result}
      </p>
      {d.questions.length === 0 ? (
        <p className="mt-2 text-sm text-ash-page">No HR answers yet.</p>
      ) : (
        <table className="mt-3 text-sm">
          <thead>
            <tr className="text-left text-xs text-ash-page">
              <th className="pr-6 font-medium">Question</th>
              <th className="pr-6 font-medium">Skill</th>
              <th className="pr-6 font-medium">Answers</th>
              <th className="font-medium">Mean score</th>
            </tr>
          </thead>
          <tbody>
            {d.questions.map((q) => (
              <tr key={q.question}>
                <td className="pr-6 text-ink">{q.question}</td>
                <td className="pr-6 text-ash-page">{q.skill}</td>
                <td className="pr-6 tabular-nums">{q.answers}</td>
                <td className="tabular-nums">{q.mean ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
