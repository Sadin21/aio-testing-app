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
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#0f172a',
        padding: 20
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="panel"
        style={{ width: '100%', maxWidth: 360 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <Lock size={18} color="#3b82f6" />
          <h3 style={{ margin: 0 }}>AIO Testing App — Sign In</h3>
        </div>
        {error && <div className="error-text" style={{ marginBottom: 10 }}>{error}</div>}
        <div className="form-stack">
          <label className="muted">Username</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} required />
          <label className="muted" style={{ marginTop: 6 }}>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <button
            className="btn primary"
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
