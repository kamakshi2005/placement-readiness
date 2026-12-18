import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import StartInterview from '../components/StartInterview.jsx';
import StartAptitude from '../components/StartAptitude.jsx';
import StartHr from '../components/StartHr.jsx';
import { Button, Card, Notice, PageHeader } from '../components/ui/index.jsx';

// Phase 7 (C5/D3): one place to start practising: Aptitude (no AI, instant) and Technical (the start box that also
// stays on the analysis page). Phase 9: HR (typed answers, guide cards, feedback + a second try).
export default function Practice() {
  const { user } = useAuth();
  const [analyses, setAnalyses] = useState(null);
  const [current, setCurrent] = useState(null);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState('');
  const [hr, setHr] = useState(null); // Phase 9: HR round status

  useEffect(() => {
    api('/analysis')
      .then((d) => {
        setAnalyses(d.analyses);
        setChosen(d.analyses[0]?._id || '');
      })
      .catch((e) => setError(e.message));
    api('/hr/status').then(setHr).catch(() => {});
    api('/interviews')
      .then((d) => setCurrent(d.interviews.find((iv) => iv.status === 'in_progress') || null))
      .catch(() => {});
  }, []);

  const analysis = analyses?.find((a) => a._id === chosen);
  return (
    <div>
      <PageHeader title="Practice">Pick a round. The order on your Journey is only a suggestion: practise whatever helps you most today.</PageHeader>
      {error && <Notice tone="error">{error}</Notice>}
      {current && (
        <Notice className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <span>You have {current.adaptive?.domain === 'hr' ? 'an HR practice session' : `an interview (${current.jdTitle || 'Untitled job'})`} in progress.</span>
          <Button to={`/interview/${current._id}`} variant="outline" size="sm">
            Continue it
          </Button>
        </Notice>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <div id="aptitude" className="flex flex-col gap-3">
          <Card className="flex flex-col gap-2">
            <h2 className="text-2xl">Aptitude</h2>
            <p className="text-sm text-ash">
              Eight quantitative topics (percentages, profit and loss, ratios, averages, number system, interest, time and work, speed and
              distance). Each topic starts with a short, simple explanation, and every answer shows the worked solution. Answers are
              checked exactly, so your estimates firm up quickly.
            </p>
          </Card>
          <StartAptitude />
        </div>

        <div id="technical" className="flex flex-col gap-3">
          <Card className="flex flex-col gap-2">
            <h2 className="text-2xl">Technical</h2>
            {!analyses && !error && <p className="text-sm text-ash">Loading…</p>}
            {analyses?.length === 0 && (
              <>
                <p className="text-sm text-ash">Technical practice uses the skills from a job description. Start with a resume analysis.</p>
                {!user.isDemo && (
                  <Button to="/analyze" variant="primary" className="self-start">
                    Analyse my resume
                  </Button>
                )}
              </>
            )}
            {analyses?.length > 0 && (
              <label className="text-sm text-ash">
                Practise for{' '}
                {analyses.length === 1 ? (
                  <span className="font-medium text-ink">{analysis?.jdTitle || 'Untitled job'}</span>
                ) : (
                  <select value={chosen} onChange={(e) => setChosen(e.target.value)} className="ml-1 rounded-btn border border-mocha bg-white px-2 py-1 text-ink">
                    {analyses.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.jdTitle || 'Untitled job'} ({new Date(a.createdAt).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                )}{' '}
                · <Link to={`/analysis/${chosen}`}>see its skills</Link>
              </label>
            )}
          </Card>
          {analysis && <StartInterview key={analysis._id} analysisId={analysis._id} />}
        </div>

        <div id="hr" className="flex flex-col gap-3">
          <Card className="flex flex-col gap-2">
            <h2 className="text-2xl">HR</h2>
            <p className="text-sm text-ash">
              Eight common HR questions: introducing yourself, strengths and weaknesses, why this role, your project, teamwork, mistakes, goals
              and practical questions, and salary. Each starts with a short guide; feedback shows what made your answer specific and what to
              add. Questions use your latest analysis when there is one.
            </p>
          </Card>
          <StartHr status={hr} />
        </div>
      </div>
    </div>
  );
}
