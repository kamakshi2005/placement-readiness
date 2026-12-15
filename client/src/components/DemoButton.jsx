import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Button } from './ui/index.jsx';

// "Try the demo": a temporary account with fictional data (resume analysis, a scored interview, aptitude
// progress, mastery history). No password; it expires after 24 hours.
// variant: 'primary' on the login page (Phase 7), 'outline' elsewhere.
export default function DemoButton({ variant = 'outline', note = true }) {
  const { config, startDemo } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!config.demo) return null;

  async function go() {
    setBusy(true);
    setError('');
    try {
      await startDemo();
      navigate('/', { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <Button variant={variant} onClick={go} disabled={busy} className="w-full">
        {busy ? 'Preparing your demo…' : 'Try the demo'}
      </Button>
      {note && <p className="text-center text-xs text-ash">Sample data · your own temporary copy · deleted after 24 h</p>}
      {error && <p className="text-sm text-error" role="alert">{error}</p>}
    </div>
  );
}
