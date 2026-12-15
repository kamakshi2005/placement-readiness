import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { AuthCard, Divider, Field } from '../components/AuthForm.jsx';
import DemoButton from '../components/DemoButton.jsx';
import { Button } from '../components/ui/index.jsx';

export default function Signup() {
  const { user, signup, config } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', inviteCode: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (form.password.length < 8) return setError('Password must be at least 8 characters');
    setBusy(true);
    try {
      await signup(form.name, form.email, form.password, form.inviteCode);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const update = (e) => setForm({ ...form, [e.target.name]: e.target.value });

  return (
    <AuthCard title="Create your account" subtitle={config.inviteRequired ? 'Sign-up is by invite code. The demo needs none.' : 'For students.'}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field label="Full name" name="name" autoComplete="name" required value={form.name} onChange={update} />
        <Field label="Email" name="email" type="email" autoComplete="email" required value={form.email} onChange={update} />
        <Field label="Password" hint="At least 8 characters" name="password" type="password" autoComplete="new-password" required value={form.password} onChange={update} />
        {config.inviteRequired && <Field label="Invite code" name="inviteCode" autoComplete="off" required value={form.inviteCode} onChange={update} />}
        {error && <p className="text-sm text-error" role="alert">{error}</p>}
        <Button type="submit" variant="primary" disabled={busy} className="w-full">
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="text-center text-sm text-ash">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold">
          Log in
        </Link>
      </p>
      {config.demo && (
        <>
          <Divider>or</Divider>
          <DemoButton note={false} />
        </>
      )}
    </AuthCard>
  );
}
