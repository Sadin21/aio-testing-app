import React, { useEffect, useMemo, useState } from 'react';
import { Play, Square, CheckCircle2, XCircle, Clock, ArrowRight } from 'lucide-react';
import type { RunSummary, TestCase } from '../types';
import { StepDetailCard } from './StepDetailCard';

interface Props {
  projectId: string;
  testCases: TestCase[];
  runHistory: RunSummary[];
  authHeaders: Record<string, string>;
  onBatchDone: () => void;
  onJumpToStep: (testCaseId: string, stepId: string) => void;
  onRunSingle: (testCaseId: string) => void;
}

export function BatchRunPanel({
  projectId,
  testCases,
  runHistory,
  authHeaders,
  onBatchDone,
  onJumpToStep,
  onRunSingle
}: Props) {
  const [concurrency, setConcurrency] = useState(1);
  const [showBrowser, setShowBrowser] = useState(true);
  const [running, setRunning] = useState(false);
  const [filter, setFilter] = useState<'all' | 'passed' | 'failed'>('all');
  const [selectedRun, setSelectedRun] = useState<RunSummary | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    completed: number;
    total: number;
    passed: number;
    failed: number;
    currentCode: string;
    currentName: string;
  } | null>(null);
  const [liveRuns, setLiveRuns] = useState<RunSummary[]>([]);

  // Latest run per test case (combining persisted runHistory + current live run)
  const latestByTc = useMemo(() => {
    const map = new Map<string, RunSummary>();
    for (const r of runHistory || []) {
      if (!map.has(r.testCaseId)) map.set(r.testCaseId, r);
    }
    for (const r of liveRuns) {
      map.set(r.testCaseId, r);
    }
    return map;
  }, [runHistory, liveRuns]);

  const orderedRuns = useMemo(() => {
    const items: Array<{ tc: TestCase; run: RunSummary | null }> = testCases.map((tc) => ({
      tc,
      run: latestByTc.get(tc.id) || null
    }));
    if (filter === 'passed') return items.filter((i) => i.run?.status === 'passed');
    if (filter === 'failed') return items.filter((i) => i.run && i.run.status !== 'passed');
    return items;
  }, [testCases, latestByTc, filter]);

  const summaryCounts = useMemo(() => {
    let passed = 0;
    let failed = 0;
    for (const tc of testCases) {
      const r = latestByTc.get(tc.id);
      if (!r) continue;
      if (r.status === 'passed') passed++;
      else failed++;
    }
    return { total: testCases.length, passed, failed, ran: passed + failed };
  }, [testCases, latestByTc]);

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
          };
        };
        if (parsed.event === 'batch:progress' && parsed.payload?.projectId === projectId) {
          const p = parsed.payload;
          setProgress({
            completed: p.completed || 0,
            total: p.total || testCases.length,
            passed: p.passed || 0,
            failed: p.failed || 0,
            currentCode: p.currentCode || '',
            currentName: p.currentName || ''
          });
        }
      } catch {
        // Ignore malformed frame
      }
    };
    return () => ws.close();
  }, [projectId, testCases.length]);

  const handleRunAll = async () => {
    if (testCases.length === 0) return;
    setRunning(true);
    setLiveRuns([]);
    setSelectedRun(null);
    setMsg(null);
    setProgress({
      completed: 0,
      total: testCases.length,
      passed: 0,
      failed: 0,
      currentCode: '',
      currentName: 'Memulai batch...'
    });
    try {
      const res = await fetch(`/api/projects/${projectId}/run-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          testCaseIds: testCases.map((t) => t.id),
          concurrency,
          headless: !showBrowser
        })
      });
      const data = (await res.json()) as {
        success?: boolean;
        status?: string;
        summaries?: RunSummary[];
      };
      if (data.success) {
        if (Array.isArray(data.summaries)) setLiveRuns(data.summaries);
        setMsg(
          `Batch selesai (${concurrency}x worker, ${showBrowser ? 'browser tampil' : 'headless'}): ${data.status?.toUpperCase()} (${data.summaries?.length || 0} TC)`
        );
        onBatchDone();
      }
    } finally {
      setRunning(false);
    }
  };

  const handleStop = async () => {
    setMsg('Menghentikan batch...');
    await fetch(`/api/projects/${projectId}/stop-batch`, {
      method: 'POST',
      headers: authHeaders
    });
  };

  return (
    <div className="panel">
      <div className="panel-header" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h3>Batch Run & Report ({summaryCounts.ran}/{summaryCounts.total} TC)</h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            style={{ width: 110 }}
            value={concurrency}
            disabled={running}
            onChange={(e) => setConcurrency(Number(e.target.value))}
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
              disabled={running}
              onChange={(e) => setShowBrowser(e.target.checked)}
            />
            Tampilkan Browser
          </label>
          <button
            className="btn success"
            disabled={running || testCases.length === 0}
            onClick={() => void handleRunAll()}
          >
            <Play size={13} /> {running ? 'Running...' : `Run All (${testCases.length} TC)`}
          </button>
          {running && (
            <button className="btn danger" onClick={() => void handleStop()}>
              <Square size={12} /> Stop
            </button>
          )}
        </div>
      </div>

      {msg && <div className="muted" style={{ marginBottom: 10 }}>{msg}</div>}

      {/* Progress Bar */}
      <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, background: '#0f172a', border: '1px solid #334155' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
          <span>
            <strong>
              {progress && running ? `${progress.completed} / ${progress.total}` : `${summaryCounts.ran} / ${summaryCounts.total}`}
            </strong>{' '}
            TC selesai ·{' '}
            <span style={{ color: '#34d399' }}>
              Passed: {progress && running ? progress.passed : summaryCounts.passed}
            </span>{' '}
            ·{' '}
            <span style={{ color: '#f87171' }}>
              Failed: {progress && running ? progress.failed : summaryCounts.failed}
            </span>
          </span>
          <span className="muted">
            {summaryCounts.total > 0
              ? `${Math.round(((progress && running ? progress.completed : summaryCounts.ran) / summaryCounts.total) * 100)}%`
              : '0%'}
          </span>
        </div>
        <div style={{ height: 10, borderRadius: 999, background: '#1e293b', overflow: 'hidden', display: 'flex' }}>
          <div
            style={{
              width: `${summaryCounts.total > 0 ? ((progress && running ? progress.passed : summaryCounts.passed) / summaryCounts.total) * 100 : 0}%`,
              background: '#10b981',
              transition: 'width 0.25s ease'
            }}
          />
          <div
            style={{
              width: `${summaryCounts.total > 0 ? ((progress && running ? progress.failed : summaryCounts.failed) / summaryCounts.total) * 100 : 0}%`,
              background: '#ef4444',
              transition: 'width 0.25s ease'
            }}
          />
        </div>
        {running && progress?.currentCode && (
          <div className="muted" style={{ marginTop: 6, fontSize: 11 }}>
            Sedang jalan: <code>{progress.currentCode}</code> — {progress.currentName}
          </div>
        )}
      </div>

      {/* Filter Pills */}
      <div className="form-row" style={{ marginBottom: 10 }}>
        <button className={filter === 'all' ? 'btn primary' : 'btn'} onClick={() => setFilter('all')}>
          Semua ({summaryCounts.total})
        </button>
        <button className={filter === 'passed' ? 'btn success' : 'btn'} onClick={() => setFilter('passed')}>
          Passed ({summaryCounts.passed})
        </button>
        <button className={filter === 'failed' ? 'btn danger' : 'btn'} onClick={() => setFilter('failed')}>
          Failed ({summaryCounts.failed})
        </button>
      </div>

      {/* Split View: Results List + Selected Detail Report */}
      <div style={{ display: 'grid', gridTemplateColumns: selectedRun ? '1fr 1fr' : '1fr', gap: 12 }}>
        <div style={{ maxHeight: 480, overflowY: 'auto', border: '1px solid #334155', borderRadius: 8 }}>
          {orderedRuns.length === 0 ? (
            <div className="muted" style={{ padding: 14 }}>Tidak ada test case pada filter ini.</div>
          ) : (
            <table className="table">
              <tbody>
                {orderedRuns.map(({ tc, run }) => {
                  const isSelected = selectedRun?.testCaseId === tc.id;
                  const failedStep = run?.stepResults?.find((s) => s.status === 'failed');
                  return (
                    <tr
                      key={tc.id}
                      onClick={() => run && setSelectedRun(run)}
                      style={{
                        cursor: run ? 'pointer' : 'default',
                        background: isSelected ? 'rgba(59,130,246,0.16)' : undefined
                      }}
                    >
                      <td style={{ width: 64 }}>
                        {run ? (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              color: run.status === 'passed' ? '#34d399' : '#f87171'
                            }}
                          >
                            {run.status.toUpperCase()}
                          </span>
                        ) : (
                          <span className="muted" style={{ fontSize: 10 }}>-</span>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600, fontSize: 12 }}>
                          <code>{tc.scenarioCode}</code> — {tc.name}
                        </div>
                        {failedStep && (
                          <div style={{ fontSize: 11, color: '#fca5a5', marginTop: 2 }}>
                            Step #{failedStep.stepOrder} ({failedStep.type}): {(failedStep.error || '').split('\n')[0].slice(0, 90)}
                          </div>
                        )}
                      </td>
                      <td style={{ width: 70, textAlign: 'right' }} className="muted">
                        {run ? `${run.durationMs}ms` : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {selectedRun && (
          <div style={{ maxHeight: 480, overflowY: 'auto', border: '1px solid #334155', borderRadius: 8, padding: 12, background: '#0f172a' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
              <div>
                <strong>{selectedRun.scenarioCode}</strong>
                <div className="muted" style={{ fontSize: 11 }}>{selectedRun.scenarioName}</div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn success" style={{ fontSize: 11, padding: '4px 8px' }} onClick={() => onRunSingle(selectedRun.testCaseId)}>
                  <Play size={11} /> Run Ulang
                </button>
                <button className="btn" style={{ fontSize: 11, padding: '4px 8px' }} onClick={() => setSelectedRun(null)}>
                  Tutup
                </button>
              </div>
            </div>
            <ul className="result-list">
              {(selectedRun.stepResults || []).map((r) => (
                <li key={r.stepId} className={`result-item ${r.status}`}>
                  <div className="result-head">
                    {r.status === 'passed' ? (
                      <CheckCircle2 size={14} />
                    ) : r.status === 'failed' ? (
                      <XCircle size={14} />
                    ) : (
                      <Clock size={14} />
                    )}
                    <strong>Step {r.stepOrder}: {r.type}</strong>
                    <span className="muted">{r.durationMs}ms</span>
                    {r.status === 'failed' && (
                      <button
                        className="btn"
                        style={{ marginLeft: 'auto', fontSize: 10, padding: '2px 6px' }}
                        onClick={() => onJumpToStep(selectedRun.testCaseId, r.stepId)}
                      >
                        Go to Step #{r.stepOrder} <ArrowRight size={10} />
                      </button>
                    )}
                  </div>
                  {r.usedSelector && <div className="code">{r.usedSelector}</div>}
                  {r.error && <div className="error-text">{r.error}</div>}
                  <StepDetailCard result={r} />
                  {r.screenshotFile && (
                    <img
                      className="shot"
                      src={`/api/artifacts/${projectId}/screenshots/${r.screenshotFile}`}
                      alt={`Step ${r.stepOrder}`}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
