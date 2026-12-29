import React, { useState } from 'react';
import { Lock } from 'lucide-react';

export interface CurrentUser {
  id: string;
  username: string;
  role: 'admin' | 'qa' | 'viewer';
}

interface LoginProps {
  onLogin: (token: string, user: CurrentUser) => void;
}

export function LoginScreen({ onLogin }: LoginProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const data = (await res.json()) as {
        success?: boolean;
        token?: string;
        user?: CurrentUser;
        error?: string;
      };
      if (!data.success || !data.token || !data.user) {
        setError(data.error || 'Login gagal');
        return;
      }
      onLogin(data.token, data.user);
    } catch {
      setError('Tidak dapat terhubung ke server');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-5">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="card w-full max-w-[380px] !p-6"
      >
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-fg)]">
            <Lock size={16} />
          </div>
          <div>
            <h3 className="!m-0 text-[16px] font-semibold text-[var(--text-primary)]">
              AIO Testing App
            </h3>
            <p className="m-0 text-[12px] text-[var(--text-muted)]">
              Sign in to continue to your workspace
            </p>
          </div>
        </div>
        {error && (
          <div className="mb-3 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-[12px] text-[var(--danger)]">
            {error}
          </div>
        )}
        <div className="form-stack">
          <label className="text-[12px] font-medium text-[var(--text-secondary)]">Username</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} required />
          <label className="mt-1 text-[12px] font-medium text-[var(--text-secondary)]">Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button
            className="btn primary mt-2 !h-9 w-full"
            type="submit"
            disabled={loading}
            style={{ marginTop: 10 }}
          >
            {loading ? 'Masuk...' : 'Sign In'}
          </button>
        </div>
      </form>
    </div>
  );
}
