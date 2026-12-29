import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Play, Clock } from 'lucide-react';
import type { TestCase } from '../types';

interface SuiteSchedule {
  id: string;
  projectId: string;
  name: string;
  testCaseIds: string[];
  intervalMinutes: number;
  enabled: boolean;
  lastRunAt?: number | null;
  lastStatus?: 'passed' | 'failed' | 'stopped' | null;
  nextRunAt?: number | null;
}

interface Props {
  projectId: string;
  testCases: TestCase[];
  authHeaders: Record<string, string>;
  onRan: () => void;
}

export function SchedulesPanel({ projectId, testCases, authHeaders, onRan }: Props) {
  const [schedules, setSchedules] = useState<SuiteSchedule[]>([]);
  const [name, setName] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/schedules`, { headers: authHeaders });
    const data = (await res.json()) as { success?: boolean; schedules?: SuiteSchedule[] };
    if (data.success) setSchedules(data.schedules || []);
  }, [projectId, authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!name.trim()) return;
    const res = await fetch(`/api/projects/${projectId}/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        name: name.trim(),
        testCaseIds: testCases.map((t) => t.id),
        intervalMinutes: Math.max(1, Number(intervalMinutes || 60)),
        enabled: true
      })
    });
    if (res.ok) {
      setName('');
      await load();
    }
  };

  const handleToggle = async (s: SuiteSchedule) => {
    await fetch(`/api/schedules/${s.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({ enabled: !s.enabled })
    });
    await load();
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/schedules/${id}`, { method: 'DELETE', headers: authHeaders });
    await load();
  };

  const handleRunNow = async (s: SuiteSchedule) => {
    setRunningId(s.id);
    setMsg(null);
    try {
      const res = await fetch(`/api/schedules/${s.id}/run-now`, {
        method: 'POST',
        headers: authHeaders
      });
      const data = (await res.json()) as { success?: boolean; status?: string; summaries?: unknown[] };
      if (data.success) {
        setMsg(`Schedule "${s.name}" selesai: ${data.status?.toUpperCase()} (${data.summaries?.length || 0} TC)`);
        await load();
        onRan();
      }
    } finally {
      setRunningId(null);
    }
  };

  const webhookCurl = `curl -X POST ${window.location.origin}/api/webhooks/ci/trigger \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Secret: $CI_WEBHOOK_SECRET" \\
  -d '{"projectId":"${projectId}"}'`;

  return (
    <div className="panel">
      <div className="panel-header">
        <h3>
          <Clock size={15} style={{ verticalAlign: 'middle', marginRight: 6 }} />
          Test Suite Scheduler & CI Webhook
        </h3>
      </div>

      <div className="form-row">
        <input
          placeholder="Nama schedule (mis. Smoke Test Tiap Jam)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          type="number"
          min={1}
          style={{ width: 120 }}
          value={intervalMinutes}
          onChange={(e) => setIntervalMinutes(Number(e.target.value))}
          title="Interval (menit)"
        />
        <button className="btn primary" onClick={() => void handleCreate()}>
          <Plus size={14} /> Tambah Schedule
        </button>
      </div>

      {msg && <div className="muted" style={{ marginBottom: 10 }}>{msg}</div>}

      {schedules.length === 0 ? (
        <p className="muted">Belum ada jadwal eksekusi otomatis untuk project ini.</p>
      ) : (
        <table className="table" style={{ marginBottom: 16 }}>
          <thead>
            <tr>
              <th>Nama</th>
              <th>Interval</th>
              <th>Aktif</th>
              <th>Last Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {schedules.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td>{s.intervalMinutes} menit</td>
                <td>
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={s.enabled}
                    onChange={() => void handleToggle(s)}
                  />
                </td>
                <td>{s.lastStatus ? s.lastStatus.toUpperCase() : '-'}</td>
                <td className="actions-cell">
                  <button
                    className="btn success"
                    disabled={runningId === s.id}
                    onClick={() => void handleRunNow(s)}
                    style={{ marginRight: 4 }}
                  >
                    <Play size={12} /> {runningId === s.id ? 'Running...' : 'Run Now'}
                  </button>
                  <button className="icon-btn" onClick={() => void handleDelete(s.id)}>
                    <Trash2 size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h4>CI Webhook Trigger (GitHub Actions / GitLab CI)</h4>
      <pre
        className="code"
        style={{
          background: '#0f172a',
          padding: 10,
          borderRadius: 6,
          border: '1px solid #334155',
          overflowX: 'auto'
        }}
      >
        {webhookCurl}
      </pre>
      <div className="muted">
        Set env <code>CI_WEBHOOK_SECRET</code> di server/docker-compose untuk mengamankan endpoint trigger.
      </div>
    </div>
  );
}
