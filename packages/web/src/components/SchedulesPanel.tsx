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
  const [batchConcurrency, setBatchConcurrency] = useState(1);
  const [showBrowser, setShowBrowser] = useState(true);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    completed: number;
    total: number;
    passed: number;
    failed: number;
    currentCode: string;
    currentName: string;
  } | null>(null);
  const [batchLog, setBatchLog] = useState<Array<{ code: string; name: string; status: string; ms: number }>>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}/schedules`, { headers: authHeaders });
    const data = (await res.json()) as { success?: boolean; schedules?: SuiteSchedule[] };
    if (data.success) setSchedules(data.schedules || []);
  }, [projectId, authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(String(ev.data)) as {
          event?: string;
          payload?: {
            projectId?: string;
            completed?: number;
            total?: number;
            passed?: number;
            failed?: number;
            currentCode?: string;
            currentName?: string;
            lastStatus?: string;
            lastDurationMs?: number;
          };
        };
        if (parsed.event === 'batch:progress' && parsed.payload?.projectId === projectId) {
          const p = parsed.payload;
          setBatchProgress({
            completed: p.completed || 0,
            total: p.total || testCases.length,
            passed: p.passed || 0,
            failed: p.failed || 0,
            currentCode: p.currentCode || '',
            currentName: p.currentName || ''
          });
          if (p.lastStatus && p.currentCode) {
            setBatchLog((prev) => [
              {
                code: p.currentCode!,
                name: p.currentName || '',
                status: p.lastStatus!,
                ms: p.lastDurationMs || 0
              },
              ...prev
            ].slice(0, 50));
          }
        }
      } catch {
        // Ignore malformed frame
      }
    };
    return () => ws.close();
  }, [projectId, testCases.length]);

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

  const handleRunBatch = async () => {
    if (testCases.length === 0) return;
    setBatchRunning(true);
    setBatchLog([]);
    setBatchProgress({
      completed: 0,
      total: testCases.length,
      passed: 0,
      failed: 0,
      currentCode: '',
      currentName: 'Memulai...'
    });
    setMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/run-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          testCaseIds: testCases.map((t) => t.id),
          concurrency: batchConcurrency,
          headless: !showBrowser
        })
      });
      const data = (await res.json()) as { success?: boolean; status?: string; summaries?: unknown[] };
      if (data.success) {
        setMsg(
          `Batch run (${batchConcurrency}x worker, ${showBrowser ? 'browser tampil' : 'headless'}) selesai: ${data.status?.toUpperCase()} (${data.summaries?.length || 0} TC)`
        );
        onRan();
      }
    } finally {
      setBatchRunning(false);
    }
  };

  const handleStopBatch = async () => {
    setMsg('Menghentikan batch...');
    await fetch(`/api/projects/${projectId}/stop-batch`, {
      method: 'POST',
      headers: authHeaders
    });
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

      <div className="form-row" style={{ alignItems: 'center', marginBottom: 14, paddingBottom: 12, borderBottom: '1px solid #334155', flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 600 }}>Batch Runner (Paralel):</span>
        <select
          style={{ width: 110 }}
          value={batchConcurrency}
          disabled={batchRunning}
          onChange={(e) => setBatchConcurrency(Number(e.target.value))}
        >
          <option value={1}>1x worker</option>
          <option value={2}>2x worker</option>
          <option value={3}>3x worker</option>
          <option value={4}>4x worker</option>
        </select>
        <label className="checkbox-row" style={{ margin: 0, cursor: 'pointer', whiteSpace: 'nowrap' }}>
          <input
            type="checkbox"
            checked={showBrowser}
            disabled={batchRunning}
            onChange={(e) => setShowBrowser(e.target.checked)}
          />
          Tampilkan Browser
        </label>
        <button
          className="btn success"
          disabled={batchRunning || testCases.length === 0}
          onClick={() => void handleRunBatch()}
        >
          <Play size={13} /> {batchRunning ? 'Running Batch...' : `Run All (${testCases.length} TC)`}
        </button>
        {batchRunning && (
          <button className="btn danger" onClick={() => void handleStopBatch()}>
            Stop
          </button>
        )}
      </div>

      {batchProgress && (
        <div style={{ marginBottom: 14, padding: 10, borderRadius: 8, background: '#0f172a', border: '1px solid #334155' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
            <span>
              <strong>{batchProgress.completed} / {batchProgress.total}</strong> TC selesai ·{' '}
              <span style={{ color: '#34d399' }}>Passed: {batchProgress.passed}</span> ·{' '}
              <span style={{ color: '#f87171' }}>Failed: {batchProgress.failed}</span>
            </span>
            <span className="muted">
              {batchProgress.total > 0 ? Math.round((batchProgress.completed / batchProgress.total) * 100) : 0}%
            </span>
          </div>
          <div style={{ height: 10, borderRadius: 999, background: '#1e293b', overflow: 'hidden', display: 'flex' }}>
            <div
              style={{
                width: `${batchProgress.total > 0 ? (batchProgress.passed / batchProgress.total) * 100 : 0}%`,
                background: '#10b981',
                transition: 'width 0.25s ease'
              }}
            />
            <div
              style={{
                width: `${batchProgress.total > 0 ? (batchProgress.failed / batchProgress.total) * 100 : 0}%`,
                background: '#ef4444',
                transition: 'width 0.25s ease'
              }}
            />
          </div>
          {batchRunning && batchProgress.currentCode && (
            <div className="muted" style={{ marginTop: 6, fontSize: 11 }}>
              Sedang jalan: <code>{batchProgress.currentCode}</code> — {batchProgress.currentName}
            </div>
          )}
          {batchLog.length > 0 && (
            <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', maxHeight: 420, overflowY: 'auto', fontSize: 12 }}>
              {batchLog.map((item, i) => (
                <li key={`${item.code}-${i}`} style={{ padding: '2px 0', display: 'flex', gap: 8 }}>
                  <span style={{ color: item.status === 'passed' ? '#34d399' : '#f87171', fontWeight: 700, minWidth: 50 }}>
                    {item.status.toUpperCase()}
                  </span>
                  <code>{item.code}</code>
                  <span className="muted ellipsis">{item.name}</span>
                  <span className="muted" style={{ marginLeft: 'auto' }}>{item.ms}ms</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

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
