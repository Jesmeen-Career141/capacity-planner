import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createUser, getUsers, updateUser } from '../api/auth';
import { getTAs } from '../api/tas';
import { useAuth } from '../auth/AuthContext';
import FieldProblem from '../components/FieldProblem';
import Skeleton from '../components/Skeleton';
import useFieldCheck from '../utils/useFieldCheck';
import './TAs.css';
import './Login.css';

const EMPTY = { name: '', email: '', role: 'ta', ta: '', password: '' };

const loginState = (u) => {
  if (!u.isActive) return 'Switched off';
  if (u.ta?.status === 'Left') return 'Blocked (TA left)';
  return u.mustChangePassword ? 'First password not changed yet' : 'Active';
};

export default function Accounts() {
  const { user: me } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState(null); // null = closed; has _id when editing
  const { data: users = [], isLoading, error } = useQuery({
    queryKey: ['users'],
    queryFn: () => getUsers().then(res => res.data),
  });
  const { data: tas = [] } = useQuery({
    queryKey: ['loginTAs'],
    queryFn: () => getTAs().then(res => res.data),
  });

  const done = () => {
    queryClient.invalidateQueries({ queryKey: ['users'] });
    setForm(null);
  };
  const save = useMutation({
    mutationFn: ({ _id, password, ...rest }) => {
      const body = { ...rest, ta: rest.ta || null };
      if (password) body.password = password;
      return _id ? updateUser(_id, body) : createUser(body);
    },
    onSuccess: done,
  });
  const toggle = useMutation({
    mutationFn: (u) => updateUser(u._id, { isActive: !u.isActive }),
    onSuccess: done,
    onError: (err) => alert(err.response?.data?.error || 'Could not change this login.'),
  });

  const { problems, formProps, field, checkAll, clear } = useFieldCheck();
  const open = (u) => {
    save.reset();
    clear();
    setForm(u ? { _id: u._id, name: u.name, email: u.email, role: u.role, ta: u.ta?._id || '', password: '' } : EMPTY);
  };
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  return (
    <div className="tas">
      <div className="tas-header">
        <h1>Accounts</h1>
        <button type="button" className="btn-primary" onClick={() => open(null)}>Add login</button>
      </div>

      {error && <div className="no-tas">The logins could not be loaded.</div>}
      {isLoading && <Skeleton rows={8} />}
      {!error && !isLoading && (
        <div style={{ overflowX: 'auto' }}>
          <table className="tas-table">
            <thead>
              <tr><th>Name</th><th>Email</th><th>Role</th><th>TA</th><th>Login</th><th>Last sign-in</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u._id}>
                  <td>{u.name}</td>
                  <td>{u.email}</td>
                  <td>{u.role === 'admin' ? 'Admin' : 'TA (view only)'}</td>
                  <td>{u.ta?.name || '–'}</td>
                  <td>{loginState(u)}</td>
                  <td>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString('en-GB') : 'Never'}</td>
                  <td className="actions-cell">
                    <button type="button" className="action-toggle" onClick={() => open(u)}>Edit</button>
                    {u._id !== me._id && (
                      <button type="button" className="action-toggle" disabled={toggle.isPending} onClick={() => toggle.mutate(u)}>
                        {u.isActive ? 'Switch off' : 'Switch on'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="modal-overlay" onClick={() => setForm(null)}>
          <form className="modal" onClick={e => e.stopPropagation()} {...formProps} onSubmit={e => { e.preventDefault(); if (checkAll(e.currentTarget)) save.mutate(form); }}>
            <h3>{form._id ? 'Edit login' : 'Add login'}</h3>
            <div className="modal-form">
              <label htmlFor="acc-name">Name</label>
              <input id="acc-name" type="text" required {...field('name')} value={form.name} onChange={set('name')} />
              <FieldProblem problems={problems} name="name" />
              <label htmlFor="acc-email">Email</label>
              <input id="acc-email" type="email" required {...field('email')} value={form.email} onChange={set('email')} />
              <FieldProblem problems={problems} name="email" />
              <label htmlFor="acc-role">Role</label>
              <select id="acc-role" value={form.role} onChange={set('role')}>
                <option value="ta">TA (view only)</option>
                <option value="admin">Admin (can edit everything)</option>
              </select>
              <label htmlFor="acc-ta">TA in the planner</label>
              <select id="acc-ta" {...field('ta')} value={form.ta} required={form.role === 'ta'} onChange={set('ta')}>
                <option value="">None</option>
                {tas.filter(t => t.status === 'Active' || t._id === form.ta).map(t => (
                  <option key={t._id} value={t._id}>{t.name}</option>
                ))}
              </select>
              <FieldProblem problems={problems} name="ta" />
              <label htmlFor="acc-password">{form._id ? 'New first password (leave empty to keep)' : 'First password (at least 8 characters)'}</label>
              <input id="acc-password" type="text" autoComplete="off" minLength={8} required={!form._id}
                {...field('password')} value={form.password} onChange={set('password')} />
              <FieldProblem problems={problems} name="password" />
              {save.error && (
                <div className="login-error" role="alert">{save.error.response?.data?.error || 'Could not save.'}</div>
              )}
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setForm(null)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
