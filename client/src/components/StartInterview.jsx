import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, waitForJob } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import ProgressPanel, { useBusyTimer } from './ProgressPanel.jsx';

const FIXED_STEPS = [
  'Choosing skills: gaps from this analysis first, then skills your resume claims',
  'Writing the questions for your skills and projects (AI)',
  'Preparing the interview',
];
const ADAPTIVE_STEPS = [
  'Updating your skill mastery and choosing the target skills',
  'Picking the first question (writing new bank questions if needed, AI)',
  'Checking new questions once for quality (AI)',
];

const TYPES = {
  practice: {
    label: 'Adaptive practice',
    text: 'One question at a time, aimed at your weakest skills. A skill that is new for you starts with a short lesson; a skill you may know starts with a quick check. You see your score and feedback after every answer, and the next question adapts. Up to 10 questions.',
  },
  assess: {
    label: 'Adaptive assessment',
    text: 'Finds out quickly what you know: each question is the one that tells us the most about your skills. Feedback at the end. Up to 10 questions.',
  },
  fixed: {
    label: 'Fixed interview',
    text: 'A full mock interview written up front (technical, project and HR questions), scored at the end.',
  },
};

// "Start" box on the analysis result page
export default function StartInterview({ analysisId }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const inStudy = !!user.studyGroup;
  const [type, setType] = useState('practice');
  const [mode, setMode] = useState('gap');
  const [preset, setPreset] = useState('standard');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null); // interview already in progress
  const seconds = useBusyTimer(busy);
  const adaptive = type !== 'fixed';

  async function start() {
    setError('');
    setOpenId(null);
    setBusy(true);
    const body = adaptive ? { analysisId, mode: 'adaptive', goal: type } : { analysisId, mode, preset };
    try {
      const r = await api('/interviews', { method: 'POST', body });
      // adaptive: the session exists at once (the first question is prepared in the background, shown on the
      // interview page); fixed: writing the questions is a background job we wait for here
      const sessionId = r.session ? r.session._id : (await waitForJob(r.job)).sessionId;
      navigate(`/interview/${sessionId}`);
    } catch (err) {
      setError(err.message);
      if (err.data?.sessionId) setOpenId(err.data.sessionId);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-card border border-line bg-card p-5">
      <h2 className="text-xl">Practise for this job</h2>

      {!busy && (
        <fieldset className="mt-3 grid gap-2 sm:grid-cols-3">
          <legend className="sr-only">Interview type</legend>
          {Object.entries(TYPES)
            .filter(([key]) => !(user.isDemo && key === 'fixed')) // demo: adaptive sessions only (lite AI models)
            .map(([key, t]) => (
            <label
              key={key}
              className={`cursor-pointer rounded-btn border p-3 text-sm ${type === key ? 'border-masala bg-flour' : 'border-line hover:bg-flour'}`}
            >
              <input type="radio" name="type" value={key} checked={type === key} onChange={() => setType(key)} className="sr-only" />
              <span className="font-medium text-ink">{t.label}</span>
              <span className="mt-1 block text-xs text-ash-page">{t.text}</span>
            </label>
          ))}
        </fieldset>
      )}

      {user.isDemo && !busy && (
        <p className="mt-2 text-xs text-ash-page">
          Demo: adaptive practice and assessment on the existing question bank, up to 10 answers per day. Fixed interviews and new analyses
          are turned off to save the shared free AI quota; the dashboard has a scored fixed interview to look at.
        </p>
      )}

      {!adaptive && !inStudy && !busy && (
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-ash-page">Focus (after your first interview)</span>
            <select value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-btn border border-line px-2 py-1">
              <option value="gap">My skill gaps</option>
              <option value="general">General (all JD skills)</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-ash-page">Length</span>
            <select value={preset} onChange={(e) => setPreset(e.target.value)} className="rounded-btn border border-line px-2 py-1">
              <option value="standard">Standard — 8 questions (up to 23 min)</option>
              <option value="study">Short — 6 questions (up to 17 min)</option>
            </select>
          </label>
        </div>
      )}

      {error && (
        <p className="mt-3 text-sm text-error">
          {error}{' '}
          {openId && (
            <Link to={`/interview/${openId}`} className="font-medium underline">
              Go to it
            </Link>
          )}
        </p>
      )}

      <div className="mt-4">
        {busy ? (
          <ProgressPanel
            title={adaptive ? 'Preparing your adaptive session…' : 'Preparing your interview…'}
            steps={adaptive ? ADAPTIVE_STEPS : FIXED_STEPS}
            seconds={seconds}
            firstHint={
              adaptive
                ? 'Usually a few seconds. The first time for a skill, new bank questions are written and checked (30–90 s on the free AI tier).'
                : 'Writing the questions usually takes 30–90 seconds on the free AI tier. The timer only starts when you see the first question.'
            }
          />
        ) : (
          <button onClick={start} className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner">
            Start {TYPES[type].label.toLowerCase()}
          </button>
        )}
      </div>
    </div>
  );
}
