import { useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { changePassword } from '../api/auth';
import FieldProblem from '../components/FieldProblem';
import useFieldCheck from '../utils/useFieldCheck';
import './Login.css';

const errorText = (err) => err.response?.data?.error || 'Cannot reach the planner. Please try again.';

function AuthCard({ title, text, children, ...form }) {
  return (
    <div className="login-page">
      <form className="login-card" {...form}>
        <img src="/career141Logo.png" alt="Career141" className="login-logo" />
        <h1>{title}</h1>
        {text && <p>{text}</p>}
        {children}
      </form>
    </div>
  );
}

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { problems, formProps, field, checkAll } = useFieldCheck();

  const submit = async (e) => {
    e.preventDefault();
    if (!checkAll(e.currentTarget)) return;
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <AuthCard title="Capacity Planner" text="Sign in with your Career141 email." {...formProps} onSubmit={submit}>
      <label htmlFor="login-email">Email</label>
      <input id="login-email" type="email" autoComplete="username" required autoFocus
        {...field('email')} value={email} onChange={e => setEmail(e.target.value)} />
      <FieldProblem problems={problems} name="email" />
      <label htmlFor="login-password">Password</label>
      <input id="login-password" type="password" autoComplete="current-password" required
        {...field('password')} value={password} onChange={e => setPassword(e.target.value)} />
      <FieldProblem problems={problems} name="password" />
      {error && <div className="login-error" role="alert">{error}</div>}
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <small>You stay signed in on this device.</small>
    </AuthCard>
  );
}

// Used after the first sign-in (required) and from the user menu (optional)
export function ChangePassword({ onDone, onCancel }) {
  const { user, setUser, logout } = useAuth();
  const first = user.mustChangePassword;
  const [form, setForm] = useState({ current: '', next: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const { problems, formProps, field, checkAll } = useFieldCheck({
    again: (value) => (value && value !== form.next.trim() ? 'The two new passwords are not the same.' : ''),
  });

  const submit = async (e) => {
    e.preventDefault();
    if (!checkAll(e.currentTarget)) return;
    if (form.next !== form.again) {
      setError('The two new passwords are not the same.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await changePassword(form.current, form.next);
      setUser(data.user);
      onDone?.();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title={first ? `Welcome, ${user.name}` : 'Change password'}
      text={first ? 'Choose your own password to continue. You only do this once.' : null}
      {...formProps}
      onSubmit={submit}
    >
      <label htmlFor="pw-current">{first ? 'Password you just used' : 'Current password'}</label>
      <input id="pw-current" type="password" autoComplete="current-password" required autoFocus
        {...field('current')} value={form.current} onChange={set('current')} />
      <FieldProblem problems={problems} name="current" />
      <label htmlFor="pw-new">New password (at least 8 characters)</label>
      <input id="pw-new" type="password" autoComplete="new-password" required minLength={8}
        {...field('next')} value={form.next} onChange={set('next')} />
      <FieldProblem problems={problems} name="next" />
      <label htmlFor="pw-again">New password again</label>
      <input id="pw-again" type="password" autoComplete="new-password" required minLength={8}
        {...field('again')} value={form.again} onChange={set('again')} />
      <FieldProblem problems={problems} name="again" />
      {error && <div className="login-error" role="alert">{error}</div>}
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      <button type="button" className="btn-secondary" onClick={first ? logout : onCancel}>
        {first ? 'Sign out' : 'Cancel'}
      </button>
    </AuthCard>
  );
}
