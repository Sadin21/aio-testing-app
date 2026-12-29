import React, { useEffect, useMemo, useState } from 'react';
import { Play, Square, CheckCircle2, XCircle, Clock, ArrowRight } from 'lucide-react';
import type { RunSummary, TestCase, TestSuite } from '../types';
import { StepDetailCard } from './StepDetailCard';
import { CustomSelect } from './CustomSelect';

interface Props {
  projectId: string;
  suites: TestSuite[];
  activeSuiteId?: string | null;
  onSuiteFilterChange?: (suiteId: string) => void;
  testCases: TestCase[];
  runHistory: RunSummary[];
  authHeaders: Record<string, string>;
  onBatchDone: () => void;
  onJumpToStep: (testCaseId: string, stepId: string) => void;
  onRunSingle: (testCaseId: string) => void;
}

export function BatchRunPanel({
  projectId,
  suites,
  activeSuiteId,
  onSuiteFilterChange,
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
  const [filter, setFilter] = useState<'all' | 'passed' | 'out_of_scope' | 'failed'>('all');
  const [suiteFilter, setSuiteFilter] = useState<string>(() =>
    activeSuiteId === '__ungrouped__' ? 'ungrouped' : activeSuiteId || 'all'
  );
  const [selectedRun, setSelectedRun] = useState<RunSummary | null>(null);

  useEffect(() => {
    setSuiteFilter(activeSuiteId === '__ungrouped__' ? 'ungrouped' : activeSuiteId || 'all');
  }, [activeSuiteId]);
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

  const suiteNameMap = useMemo(
    () => new Map<string, string>((suites || []).map((s) => [s.id, s.name])),
    [suites]
  );

  const scopedTestCases = useMemo(() => {
    if (suiteFilter === 'all') return testCases;
    if (suiteFilter === 'ungrouped') return testCases.filter((tc) => !tc.suiteId);
    return testCases.filter((tc) => tc.suiteId === suiteFilter);
  }, [testCases, suiteFilter]);

  const isOutOfScope = (status?: string | null) =>
    String(status || '').toLowerCase() === 'out_of_scope';

  const orderedRuns = useMemo(() => {
    const items: Array<{ tc: TestCase; run: RunSummary | null }> = scopedTestCases.map((tc) => ({
      tc,
      run: latestByTc.get(tc.id) || null
    }));
    if (filter === 'passed') return items.filter((i) => i.run?.status === 'passed');
    if (filter === 'out_of_scope') return items.filter((i) => isOutOfScope(i.run?.status));
    if (filter === 'failed') {
      return items.filter(
        (i) => i.run && i.run.status !== 'passed' && !isOutOfScope(i.run.status)
      );
    }
    return items;
  }, [scopedTestCases, latestByTc, filter]);

  const summaryCounts = useMemo(() => {
    let passed = 0;
    let outOfScope = 0;
    let failed = 0;
    for (const tc of scopedTestCases) {
      const r = latestByTc.get(tc.id);
      if (!r) continue;
      if (r.status === 'passed') passed++;
      else if (isOutOfScope(r.status)) outOfScope++;
      else failed++;
    }
    return {
      total: scopedTestCases.length,
      passed,
      outOfScope,
      failed,
      ran: passed + outOfScope + failed
    };
  }, [scopedTestCases, latestByTc]);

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
    if (scopedTestCases.length === 0) return;
    setRunning(true);
    setLiveRuns([]);
    setSelectedRun(null);
    setMsg(null);
    setProgress({
      completed: 0,
      total: scopedTestCases.length,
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
          testCaseIds: scopedTestCases.map((t) => t.id),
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

  const doneCount = progress && running ? progress.completed : summaryCounts.ran;
  const passedCount = progress && running ? progress.passed : summaryCounts.passed;
  const outOfScopeCount = summaryCounts.outOfScope;
  const failedCount = progress && running ? progress.failed : summaryCounts.failed;
  const pct = summaryCounts.total > 0 ? Math.round((doneCount / summaryCounts.total) * 100) : 0;

  return (
    <div className="panel mx-auto max-w-[1400px]">
      <div className="panel-header">
        <div>
          <h3>Batch Run &amp; Report ({summaryCounts.ran}/{summaryCounts.total} TC)</h3>
          {msg && <p className="mt-1 mb-0 text-[12px] text-[var(--text-muted)]">{msg}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <CustomSelect
            value={suiteFilter}
            disabled={running}
            onChange={(next) => {
              setSuiteFilter(next);
              onSuiteFilterChange?.(next);
            }}
            title="Filter & jalankan berdasarkan Test Suite"
            className="max-w-[220px]"
            options={[
              { value: 'all', label: `Semua Suite (${testCases.length})` },
              ...(suites || []).map((s) => ({
                value: s.id,
                label: `${s.name} (${testCases.filter((tc) => tc.suiteId === s.id).length})`
              })),
              {
                value: 'ungrouped',
                label: `Ungrouped (${testCases.filter((tc) => !tc.suiteId).length})`
              }
            ]}
          />
          <CustomSelect
            value={String(concurrency)}
            disabled={running}
            onChange={(val) => setConcurrency(Number(val))}
            className="w-[122px]"
            options={[
              { value: '1', label: '1x worker' },
              { value: '2', label: '2x worker' },
              { value: '3', label: '3x worker' },
              { value: '4', label: '4x worker' }
            ]}
          />
          <label className="checkbox-row m-0 whitespace-nowrap">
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
            disabled={running || scopedTestCases.length === 0}
            onClick={() => void handleRunAll()}
          >
            <Play size={13} />{' '}
            {running
              ? 'Running...'
              : suiteFilter === 'all'
                ? `Run All (${scopedTestCases.length} TC)`
                : `Run Suite (${scopedTestCases.length} TC)`}
          </button>
          {running && (
            <button className="btn danger" onClick={() => void handleStop()}>
              <Square size={12} /> Stop
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar Card */}
      <div className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] p-3.5">
        <div className="mb-2 flex items-center justify-between text-[12.5px]">
          <span>
            <strong className="tabular-nums text-[var(--text-primary)]">
              {doneCount} / {summaryCounts.total}
            </strong>{' '}
            <span className="text-[var(--text-secondary)]">TC selesai</span> ·{' '}
            <span className="font-medium tabular-nums text-[var(--success)]">
              Passed: {passedCount}
            </span>{' '}
            ·{' '}
            <span className="font-medium tabular-nums text-[var(--info)]">
              Out of Scope: {outOfScopeCount}
            </span>{' '}
            ·{' '}
            <span className="font-medium tabular-nums text-[var(--danger)]">
              Failed: {failedCount}
            </span>
          </span>
          <span className="font-medium tabular-nums text-[var(--text-muted)]">{pct}%</span>
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
          <div
            className="h-full bg-[#10b981] transition-all duration-300"
            style={{ width: `${summaryCounts.total > 0 ? (passedCount / summaryCounts.total) * 100 : 0}%` }}
          />
          <div
            className="h-full bg-[#3b82f6] transition-all duration-300"
            style={{ width: `${summaryCounts.total > 0 ? (outOfScopeCount / summaryCounts.total) * 100 : 0}%` }}
          />
          <div
            className="h-full bg-[#ef4444] transition-all duration-300"
            style={{ width: `${summaryCounts.total > 0 ? (failedCount / summaryCounts.total) * 100 : 0}%` }}
          />
        </div>
        {running && progress?.currentCode && (
          <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
            Sedang jalan: <code className="font-mono text-[var(--text-primary)]">{progress.currentCode}</code> — {progress.currentName}
          </div>
        )}
      </div>

      {/* Filter Segmented Pills */}
      <div className="mb-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-1 w-fit">
        <button
          type="button"
          className={`cursor-pointer rounded-md border-0 px-3 py-1 text-[12px] font-medium transition-colors ${
            filter === 'all'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
              : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
          onClick={() => setFilter('all')}
        >
          Semua ({summaryCounts.total})
        </button>
        <button
          type="button"
          className={`cursor-pointer rounded-md border-0 px-3 py-1 text-[12px] font-medium transition-colors ${
            filter === 'passed'
              ? 'bg-[var(--bg-surface)] text-[var(--success)] shadow-xs'
              : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
          onClick={() => setFilter('passed')}
        >
          Passed ({summaryCounts.passed})
        </button>
        <button
          type="button"
          className={`cursor-pointer rounded-md border-0 px-3 py-1 text-[12px] font-medium transition-colors ${
            filter === 'out_of_scope'
              ? 'bg-[var(--bg-surface)] text-[var(--info)] shadow-xs'
              : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
          onClick={() => setFilter('out_of_scope')}
        >
          Out of Scope ({summaryCounts.outOfScope})
        </button>
        <button
          type="button"
          className={`cursor-pointer rounded-md border-0 px-3 py-1 text-[12px] font-medium transition-colors ${
            filter === 'failed'
              ? 'bg-[var(--bg-surface)] text-[var(--danger)] shadow-xs'
              : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
          onClick={() => setFilter('failed')}
        >
          Failed ({summaryCounts.failed})
        </button>
      </div>

      {/* Split View: Results List + Selected Detail Report */}
      <div className={`grid gap-3.5 ${selectedRun ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'}`}>
        <div className="max-h-[520px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-surface)]">
          {orderedRuns.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-[var(--text-muted)]">
              Tidak ada test case pada filter ini.
            </div>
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
                      className={`${run ? 'cursor-pointer' : ''} ${
                        isSelected ? 'bg-[var(--bg-subtle)]' : ''
                      }`}
                    >
                      <td className="w-[108px]">
                        {run ? (
                          <span
                            className={
                              run.status === 'passed'
                                ? 'pill-passed'
                                : isOutOfScope(run.status)
                                  ? 'pill-info'
                                  : 'pill-failed'
                            }
                          >
                            {run.status.toUpperCase()}
                          </span>
                        ) : (
                          <span className="pill-neutral">-</span>
                        )}
                      </td>
                      <td>
                        <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)]">
                          <code className="font-mono text-[11.5px] font-semibold">{tc.scenarioCode}</code> — {tc.name}
                          {suiteFilter === 'all' && tc.suiteId && suiteNameMap.get(tc.suiteId) && (
                            <span className="pill-neutral !px-1.5 !py-0 !text-[10px]">
                              {suiteNameMap.get(tc.suiteId)}
                            </span>
                          )}
                        </div>
                        {failedStep && (
                          <div className="mt-0.5 text-[11.5px] text-[var(--danger)]">
                            Step #{failedStep.stepOrder} ({failedStep.type}):{' '}
                            {(failedStep.error || '').split('\n')[0].slice(0, 90)}
                          </div>
                        )}
                      </td>
                      <td className="w-[78px] text-right font-mono text-[11.5px] tabular-nums text-[var(--text-muted)]">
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
          <div className="max-h-[520px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-canvas)] p-3.5">
            <div className="mb-3 flex items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
              <div>
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {selectedRun.scenarioCode}
                </div>
                <div className="text-[12px] text-[var(--text-muted)]">{selectedRun.scenarioName}</div>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button
                  className="btn success !h-7 !px-2.5 !text-[11.5px]"
                  onClick={() => onRunSingle(selectedRun.testCaseId)}
                >
                  <Play size={11} /> Run Ulang
                </button>
                <button
                  className="btn !h-7 !px-2.5 !text-[11.5px]"
                  onClick={() => setSelectedRun(null)}
                >
                  Tutup
                </button>
              </div>
            </div>
            <ul className="result-list">
              {(selectedRun.stepResults || []).map((r) => (
                <li key={r.stepId} className={`result-item ${r.status}`}>
                  <div className="result-head">
                    {r.status === 'passed' ? (
                      <CheckCircle2 size={14} className="text-[var(--success)]" />
                    ) : r.status === 'failed' ? (
                      <XCircle size={14} className="text-[var(--danger)]" />
                    ) : (
                      <Clock size={14} className="text-[var(--text-muted)]" />
                    )}
                    <strong className="text-[12.5px]">
                      Step {r.stepOrder}: {r.type}
                    </strong>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {r.durationMs}ms
                    </span>
                    {r.status === 'failed' && (
                      <button
                        className="btn !ml-auto !h-6 !px-2 !text-[11px]"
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
