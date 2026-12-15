import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { AuthCard, Divider, Field } from '../components/AuthForm.jsx';
import DemoButton from '../components/DemoButton.jsx';
import { Button } from '../components/ui/index.jsx';

export default function Login() {
  const { user, login, config } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(form.email, form.password);
      // go back to the page the user originally wanted, if any
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const update = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  // The demo is THE primary action on this page (Phase 7, B6); without a demo, logging in is.
  return (
    <AuthCard title="Welcome" subtitle={config.demo ? 'Try it straight away, or log in to your account.' : 'Log in to your account.'}>
      {config.demo && (
        <>
          <DemoButton variant="primary" />
          <Divider>or log in</Divider>
        </>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field label="Email" name="email" type="email" autoComplete="email" placeholder="you@college.edu" required value={form.email} onChange={update} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required value={form.password} onChange={update} />
        {error && <p className="text-sm text-error" role="alert">{error}</p>}
        <Button type="submit" variant={config.demo ? 'outline' : 'primary'} disabled={busy} className="w-full">
          {busy ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
      <p className="text-center text-sm text-ash">
        {config.inviteRequired ? 'Have an invite code? ' : 'New here? '}
        <Link to="/signup" className="font-semibold">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
