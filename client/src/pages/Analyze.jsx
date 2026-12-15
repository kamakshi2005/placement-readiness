import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, waitForJob } from '../lib/api.js';
import ProgressPanel, { useBusyTimer } from '../components/ProgressPanel.jsx';

const MAX_MB = 2;

// What happens on the server, in order (shown as steps, not a fake percentage)
const STEPS = [
  'Reading your PDF and removing personal details',
  'Extracting skills from your resume and the job description (AI)',
  'Matching skills — exact names, then meaning similarity',
  'AI check for borderline skills, then calculating the score',
];

export default function Analyze() {
  const navigate = useNavigate();
  const [file, setFile] = useState(null);
  const [jdTitle, setJdTitle] = useState('');
  const [jdText, setJdText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seconds = useBusyTimer(busy);

  function pickFile(e) {
    const f = e.target.files[0];
    setError('');
    if (f && f.type !== 'application/pdf') {
      setError('Please choose a PDF file');
      return setFile(null);
    }
    if (f && f.size > MAX_MB * 1024 * 1024) {
      setError(`PDF is too large (max ${MAX_MB} MB)`);
      return setFile(null);
    }
    setFile(f || null);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!file) return setError('Please upload your resume as a PDF');
    if (jdText.trim().length < 100) return setError('Paste the full job description (at least 100 characters)');

    const form = new FormData();
    form.append('resume', file);
    form.append('jdTitle', jdTitle);
    form.append('jdText', jdText);

    setBusy(true);
    try {
      // Phase 6: the upload returns at once with a background job; we poll it until the analysis exists
      const { job } = await api('/analysis', { method: 'POST', body: form });
      const { analysisId } = await waitForJob(job);
      navigate(`/analysis/${analysisId}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-card border border-line bg-card p-6">
      <h1 className="text-3xl">New resume–JD analysis</h1>
      <p className="mt-1 text-sm text-ash-page">
        Upload your resume and paste a job description to see which required skills you have and which are missing.
      </p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <label className="block text-sm">
          <span className="text-ink">Resume (PDF, max {MAX_MB} MB)</span>
          <input
            type="file"
            accept="application/pdf"
            onChange={pickFile}
            disabled={busy}
            className="mt-1 block w-full text-sm text-ash-page file:mr-3 file:rounded-btn file:border-0 file:bg-flour file:px-3 file:py-2 file:text-ink hover:file:bg-track"
          />
          <span className="mt-1 block text-xs text-ash-page">
            Your phone number, email, links and name are removed before the text is sent to the AI. The PDF itself is not stored.
          </span>
          <span className="mt-2 block rounded-btn bg-mocha/40 px-3 py-2 text-xs text-masala">
            <b>Data notice:</b> the remaining resume text and the job description are sent to Google's Gemini API (free tier), and Google
            may use free-tier data to improve its products. Removal of contact details is automatic and can miss unusual formats, so
            do not upload anything you would not share. You can delete your analyses and interviews at any time (Account → Delete my
            data).
          </span>
        </label>

        <label className="block text-sm">
          <span className="text-ink">Job title (optional)</span>
          <input
            value={jdTitle}
            onChange={(e) => setJdTitle(e.target.value)}
            maxLength={150}
            disabled={busy}
            placeholder="e.g. Junior Backend Developer – Zoho"
            className="mt-1 w-full rounded-btn border border-mocha bg-white px-3.5 py-2.5 outline-none focus:border-masala focus:ring-1 focus:ring-masala"
          />
        </label>

        <label className="block text-sm">
          <span className="text-ink">Job description</span>
          <textarea
            value={jdText}
            onChange={(e) => setJdText(e.target.value)}
            rows={10}
            maxLength={20000}
            disabled={busy}
            placeholder="Paste the full job description here…"
            className="mt-1 w-full rounded-btn border border-mocha bg-white px-3.5 py-2.5 outline-none focus:border-masala focus:ring-1 focus:ring-masala"
          />
          <span className="mt-1 block text-right text-xs text-ash-page">{jdText.length} / 20000</span>
        </label>

        {error && <p className="text-sm text-error">{error}</p>}

        {busy ? (
          <ProgressPanel
            title="Analysing your resume…"
            steps={STEPS}
            seconds={seconds}
            firstHint="A first analysis usually takes 30–100 seconds on the free AI tier. Re-running the same resume and JD is almost instant."
          />
        ) : (
          <button
            type="submit"
            className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner"
          >
            Analyse
          </button>
        )}
      </form>
    </div>
  );
}
