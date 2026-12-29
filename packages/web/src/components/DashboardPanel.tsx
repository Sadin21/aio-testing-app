import React, { useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  FileCheck2,
  Gauge,
  GitBranch,
  HelpCircle,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp
} from 'lucide-react';
import type { Project, RunSummary, TestCase } from '../types';
import type { AppLang } from '../i18n';
import { CustomSelect } from './CustomSelect';

function InfoTooltip({ title, description, formula }: { title: string; description: string; formula?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        aria-label={`Info ${title}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        className="inline-flex cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
      >
        <HelpCircle size={13} />
      </button>

      {open && (
        <div
          className="absolute top-[calc(100%+8px)] left-1/2 z-40 w-[230px] -translate-x-1/2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-3 text-left"
          style={{ boxShadow: 'var(--shadow-popover)' }}
        >
          <div className="mb-1 text-[12px] font-semibold text-[var(--text-primary)]">{title}</div>
          <p className="m-0 text-[11.5px] leading-relaxed font-normal text-[var(--text-secondary)]">
            {description}
          </p>
          {formula && (
            <div className="mt-2 rounded-md border border-[var(--border)] bg-[var(--bg-muted)] px-2 py-1 font-mono text-[10.5px] text-[var(--text-muted)]">
              {formula}
            </div>
          )}
        </div>
      )}
    </span>
  );
}

interface Props {
  project: Project;
  activeSuiteId: string | null;
  lang: AppLang;
  onSelectSuite?: (suiteId: string | null) => void;
  onRefresh: () => void;
  onOpenBatchRun: () => void;
  onSelectTestCase: (tcId: string) => void;
}

type RangeKey = '7d' | '30d' | '90d' | 'all';

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return sec > 0 ? `${min}m ${sec}s` : `${min}m`;
}

function formatRelativeTime(timestamp: number): string {
  const diffMs = Math.max(0, Date.now() - timestamp);
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  return `${weeks}w ago`;
}

export function DashboardPanel({
  project,
  activeSuiteId,
  lang,
  onSelectSuite,
  onRefresh,
  onOpenBatchRun,
  onSelectTestCase
}: Props) {
  const isId = lang === 'id';
  const [range, setRange] = useState<RangeKey>('90d');
  const [scope, setScope] = useState<'suite' | 'all'>('suite');
  const [flakySearch, setFlakySearch] = useState('');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const allTestCases = project.testCases || [];
  const allRuns = project.runHistory || [];
  const suiteIds = useMemo(() => new Set((project.suites || []).map((s) => s.id)), [project.suites]);
  const activeSuiteName = useMemo(() => {
    if (!activeSuiteId) return null;
    if (activeSuiteId === '__ungrouped__') return 'Ungrouped';
    return (project.suites || []).find((s) => s.id === activeSuiteId)?.name || null;
  }, [project.suites, activeSuiteId]);

  const useSuiteScope = scope === 'suite' && Boolean(activeSuiteId);

  const scopeNoteId =
    useSuiteScope && activeSuiteName
      ? `Data dari suite ${activeSuiteName}.`
      : 'Data gabungan dari semua suite.';
  const scopeNoteEn =
    useSuiteScope && activeSuiteName
      ? `Data from suite ${activeSuiteName}.`
      : 'Combined data from all suites.';

  const kpiTips = isId
    ? {
        tracked: {
          title: 'Tracked tests',
          description: `${scopeNoteId} Total test case terdaftar; badge hijau menunjukkan persentase yang pernah dijalankan.`
        },
        passRate: {
          title: 'Run Pass Rate',
          description: `${scopeNoteId} Persentase run yang Passed dibanding total run pada periode terpilih.`,
          formula: 'Passed Runs ÷ Total Runs × 100%'
        },
        reliability: {
          title: 'Reliability Score',
          description: `${scopeNoteId} Skor keandalan (0–100) dari rasio keberhasilan dan konsistensi (rendahnya flaky test).`,
          formula: '65% Pass Rate + 35% Stabilitas'
        },
        duration: {
          title: 'Avg Run Duration',
          description: `${scopeNoteId} Rata-rata waktu eksekusi per run dalam periode yang dipilih.`,
          formula: 'Total Durasi ÷ Total Runs'
        },
        allSuites: {
          title: 'All Suites Summary',
          description:
            'Menampilkan seluruh Test Suite di project (termasuk yang kosong). Klik baris suite untuk pindah.'
        },
        mostFlaky: {
          title: 'Most Flaky Tests',
          description: `${scopeNoteId} Hingga 6 test case paling sering gagal. "flaky" = pernah lulus & gagal, "failed" = gagal terus.`
        },
        trend: {
          title: 'Daily Run Results',
          description: `${scopeNoteId} Jumlah run Passed (hijau) dan Failed (merah) per tanggal. Hover bar untuk melihat rincian & pass rate hari itu.`
        },
        slowest: {
          title: 'Slowest Tests',
          description: `${scopeNoteId} Hingga 6 test case dengan rata-rata durasi eksekusi paling lama. Klik baris untuk langsung membuka step-nya.`
        }
      }
    : {
        tracked: {
          title: 'Tracked tests',
          description: `${scopeNoteEn} Total registered test cases; the green badge shows the percentage executed.`
        },
        passRate: {
          title: 'Run Pass Rate',
          description: `${scopeNoteEn} Percentage of passed runs compared to total runs in the selected period.`,
          formula: 'Passed Runs ÷ Total Runs × 100%'
        },
        reliability: {
          title: 'Reliability Score',
          description: `${scopeNoteEn} Reliability score (0–100) blending pass rate with consistency (low flaky rate).`,
          formula: '65% Pass Rate + 35% Stability'
        },
        duration: {
          title: 'Avg Run Duration',
          description: `${scopeNoteEn} Average execution time per run in the selected period.`,
          formula: 'Total Duration ÷ Total Runs'
        },
        allSuites: {
          title: 'All Suites Summary',
          description:
            'Lists all Test Suites in the project (including empty ones). Click any suite row to switch.'
        },
        mostFlaky: {
          title: 'Most Flaky Tests',
          description: `${scopeNoteEn} Up to 6 test cases with the highest failure rates. "flaky" = mixed pass & fail, "failed" = always failing.`
        },
        trend: {
          title: 'Daily Run Results',
          description: `${scopeNoteEn} Passed (green) and Failed (red) run counts grouped by date. Hover any bar for daily pass rate details.`
        },
        slowest: {
          title: 'Slowest Tests',
          description: `${scopeNoteEn} Up to 6 test cases with the highest average duration. Click any row to open its steps.`
        }
      };

  const testCases = useMemo(() => {
    if (!useSuiteScope) return allTestCases;
    return allTestCases.filter((tc) =>
      activeSuiteId === '__ungrouped__'
        ? !tc.suiteId || !suiteIds.has(tc.suiteId)
        : tc.suiteId === activeSuiteId
    );
  }, [allTestCases, useSuiteScope, activeSuiteId, suiteIds]);

  const scopedTcIds = useMemo(() => new Set(testCases.map((tc) => tc.id)), [testCases]);

  const filteredRuns = useMemo(() => {
    const bySuite = useSuiteScope ? allRuns.filter((r) => scopedTcIds.has(r.testCaseId)) : allRuns;
    if (range === 'all') return bySuite;
    const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    return bySuite.filter((r) => (r.startedAt || 0) >= cutoff);
  }, [allRuns, range, useSuiteScope, scopedTcIds]);

  const kpis = useMemo(() => {
    const inScopeCases = testCases.filter((tc) => tc.lastRunStatus !== 'out_of_scope');
    const tracked = inScopeCases.length;
    const testedCount = inScopeCases.filter((tc) => tc.lastRunStatus !== 'untested').length;
    const coveragePct = tracked > 0 ? Math.round((testedCount / tracked) * 100) : 0;

    const executedRuns = filteredRuns.filter((r) => r.status !== 'out_of_scope');
    const totalRuns = executedRuns.length;
    const passedRuns = executedRuns.filter((r) => r.status === 'passed').length;
    const passRate = totalRuns > 0 ? Math.round((passedRuns / totalRuns) * 100) : 0;

    // Reliability: blend of pass rate and percentage of test cases with zero failures in range
    const tcStats = new Map<string, { pass: number; fail: number }>();
    for (const r of executedRuns) {
      const prev = tcStats.get(r.testCaseId) || { pass: 0, fail: 0 };
      if (r.status === 'passed') prev.pass++;
      else prev.fail++;
      tcStats.set(r.testCaseId, prev);
    }
    const flakyCount = Array.from(tcStats.values()).filter((s) => s.pass > 0 && s.fail > 0).length;
    const stableRatio = tcStats.size > 0 ? ((tcStats.size - flakyCount) / tcStats.size) * 100 : 100;
    const reliability = totalRuns > 0 ? Number((passRate * 0.65 + stableRatio * 0.35).toFixed(1)) : 0;

    const avgDurationMs =
      totalRuns > 0
        ? filteredRuns.reduce((acc, r) => acc + (r.durationMs || 0), 0) / totalRuns
        : 0;

    return {
      tracked,
      coveragePct,
      totalRuns,
      passRate,
      reliability,
      avgDurationMs,
      flakyCount
    };
  }, [testCases, filteredRuns]);

  // Left card: Suite Summary (always shows all suites in project so you can switch suites)
  const latestSummary = useMemo(() => {
    const suites = project.suites || [];
    const tcMap = new Map<string, TestCase>(allTestCases.map((tc) => [tc.id, tc]));
    const suiteNameMap = new Map<string, string>(suites.map((s) => [s.id, s.name]));
    const grouped = new Map<
      string,
      { id: string; label: string; runs: number; passed: number; failed: number; latestAt: number; tcCount: number }
    >();

    for (const s of suites) {
      grouped.set(s.id, {
        id: s.id,
        label: s.name,
        runs: 0,
        passed: 0,
        failed: 0,
        latestAt: 0,
        tcCount: allTestCases.filter((tc) => tc.suiteId === s.id).length
      });
    }

    const runsInRange =
      range === 'all'
        ? allRuns
        : allRuns.filter(
            (r) => (r.startedAt || 0) >= Date.now() - (range === '7d' ? 7 : range === '30d' ? 30 : 90) * 86400000
          );

    for (const r of runsInRange) {
      const tc = tcMap.get(r.testCaseId);
      const key = tc?.suiteId && suiteNameMap.has(tc.suiteId) ? tc.suiteId : '__ungrouped__';
      const label = key === '__ungrouped__' ? 'Ungrouped' : suiteNameMap.get(key) || 'Ungrouped';
      const ts = r.finishedAt || r.startedAt || 0;
      const cur = grouped.get(key) || {
        id: key,
        label,
        runs: 0,
        passed: 0,
        failed: 0,
        latestAt: 0,
        tcCount: allTestCases.filter((t) =>
          key === '__ungrouped__' ? !t.suiteId || !suiteNameMap.has(t.suiteId) : t.suiteId === key
        ).length
      };
      cur.runs += 1;
      if (r.status === 'passed') cur.passed += 1;
      else cur.failed += 1;
      if (ts >= cur.latestAt) cur.latestAt = ts;
      grouped.set(key, cur);
    }

    return Array.from(grouped.values())
      .sort((a, b) => b.latestAt - a.latestAt || b.tcCount - a.tcCount)
      .slice(0, 6);
  }, [project.suites, allTestCases, allRuns, range]);

  // Right card: Most Flaky / Failed Tests
  const flakyTests = useMemo(() => {
    const tcMap = new Map<string, TestCase>(testCases.map((tc) => [tc.id, tc]));
    const stats = new Map<string, { tcId: string; label: string; total: number; failed: number; passed: number }>();

    for (const r of filteredRuns) {
      const tc = tcMap.get(r.testCaseId);
      const label = tc ? `${tc.scenarioCode || 'TC'} — ${tc.name}` : r.scenarioName || r.testCaseId;
      const cur = stats.get(r.testCaseId) || { tcId: r.testCaseId, label, total: 0, failed: 0, passed: 0 };
      cur.total += 1;
      if (r.status === 'passed') cur.passed += 1;
      else cur.failed += 1;
      stats.set(r.testCaseId, cur);
    }

    const q = flakySearch.trim().toLowerCase();
    return Array.from(stats.values())
      .filter((s) => s.failed > 0)
      .filter((s) => (!q ? true : s.label.toLowerCase().includes(q)))
      .map((s) => ({
        ...s,
        rate: s.total > 0 ? (s.failed / s.total) * 100 : 0,
        isFlaky: s.passed > 0 && s.failed > 0
      }))
      .sort((a, b) => b.rate - a.rate || b.failed - a.failed)
      .slice(0, 6);
  }, [testCases, filteredRuns, flakySearch]);

  // Bottom-left chart: Daily Run Results (stacked Passed/Failed bars per calendar day)
  const dailyData = useMemo(() => {
    const byDay = new Map<string, { dateKey: string; label: string; passed: number; failed: number; total: number }>();
    const sorted = [...filteredRuns].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    const locale = isId ? 'id-ID' : 'en-US';
    for (const r of sorted) {
      const ts = r.startedAt || r.finishedAt || 0;
      if (!ts) continue;
      const d = new Date(ts);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
      const cur = byDay.get(key) || { dateKey: key, label, passed: 0, failed: 0, total: 0 };
      cur.total += 1;
      if (r.status === 'passed') cur.passed += 1;
      else cur.failed += 1;
      byDay.set(key, cur);
    }
    return Array.from(byDay.values()).slice(-14);
  }, [filteredRuns, isId]);

  // Bottom-right card: Slowest Tests (avg duration per TC)
  const slowestTests = useMemo(() => {
    const tcMap = new Map<string, TestCase>(testCases.map((tc) => [tc.id, tc]));
    const stats = new Map<string, { tcId: string; label: string; totalMs: number; count: number }>();
    for (const r of filteredRuns) {
      const tc = tcMap.get(r.testCaseId);
      const label = tc ? `${tc.scenarioCode || 'TC'} — ${tc.name}` : r.scenarioName || r.testCaseId;
      const cur = stats.get(r.testCaseId) || { tcId: r.testCaseId, label, totalMs: 0, count: 0 };
      cur.totalMs += r.durationMs || 0;
      cur.count += 1;
      stats.set(r.testCaseId, cur);
    }
    return Array.from(stats.values())
      .map((s) => ({
        tcId: s.tcId,
        label: s.label,
        avgMs: s.count > 0 ? s.totalMs / s.count : 0,
        runs: s.count
      }))
      .sort((a, b) => b.avgMs - a.avgMs)
      .slice(0, 6);
  }, [testCases, filteredRuns]);

  const maxDailyTotal = Math.max(1, ...dailyData.map((d) => d.total));
  const maxSlowMs = Math.max(1, ...slowestTests.map((t) => t.avgMs));
  const hovered = hoveredIdx !== null ? dailyData[hoveredIdx] : null;
  const headingTitle = useSuiteScope && activeSuiteName ? activeSuiteName : project.name;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
            {headingTitle}
          </h1>
          <p className="mt-1 mb-0 text-[13px] text-[var(--text-muted)]">
            Test health overview · {useSuiteScope && activeSuiteName ? project.name : 'All suites'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeSuiteName && (
            <div className="flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-0.5">
              <button
                type="button"
                onClick={() => setScope('suite')}
                className={`cursor-pointer rounded-md border-0 px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  scope === 'suite'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isId ? 'Suite Ini' : 'This Suite'}
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`cursor-pointer rounded-md border-0 px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  scope === 'all'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'bg-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isId ? 'Semua Suite' : 'All Suites'}
              </button>
            </div>
          )}
          <CustomSelect
            value={range}
            onChange={(val) => setRange(val as RangeKey)}
            align="right"
            className="w-[132px]"
            options={[
              { value: '7d', label: 'Last 7 days' },
              { value: '30d', label: 'Last 30 days' },
              { value: '90d', label: 'Last 90 days' },
              { value: 'all', label: 'All time' }
            ]}
          />
          <button type="button" className="btn !h-9 !px-3" onClick={onRefresh}>
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card flex flex-col gap-3 !p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
              Tracked tests
              <InfoTooltip {...kpiTips.tracked} />
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <FileCheck2 size={15} />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
              {kpis.tracked.toLocaleString()}
            </span>
            <span className="pill-passed !py-0.5 !text-[11px]">
              <TrendingUp size={11} /> {kpis.coveragePct}% run
            </span>
          </div>
        </div>

        <div className="card flex flex-col gap-3 !p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
              Run Pass Rate
              <InfoTooltip {...kpiTips.passRate} />
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <Activity size={15} />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
              {kpis.passRate}%
            </span>
            <span className={kpis.passRate >= 70 ? 'pill-passed !py-0.5 !text-[11px]' : 'pill-failed !py-0.5 !text-[11px]'}>
              {kpis.passRate >= 70 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
              {kpis.totalRuns} runs
            </span>
          </div>
        </div>

        <div className="card flex flex-col gap-3 !p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
              Reliability Score
              <InfoTooltip {...kpiTips.reliability} />
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <Gauge size={15} />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
              {kpis.reliability.toFixed(1)}
            </span>
            <span className={kpis.flakyCount === 0 ? 'pill-passed !py-0.5 !text-[11px]' : 'pill-failed !py-0.5 !text-[11px]'}>
              {kpis.flakyCount} flaky
            </span>
          </div>
        </div>

        <div className="card flex flex-col gap-3 !p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
              Avg Run Duration
              <InfoTooltip {...kpiTips.duration} />
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              <Clock size={15} />
            </span>
          </div>
          <div className="flex items-baseline gap-2.5">
            <span className="text-[28px] font-semibold leading-none tracking-tight tabular-nums text-[var(--text-primary)]">
              {formatDuration(kpis.avgDurationMs)}
            </span>
            <span className="pill-neutral !py-0.5 !text-[11px]">per run</span>
          </div>
        </div>
      </div>

      {/* Two-column Summary Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left: Latest Runs Summary */}
        <div className="card flex flex-col !p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="!m-0 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--text-primary)]">
              All Suites Summary
              <InfoTooltip {...kpiTips.allSuites} />
            </h3>
            <button
              type="button"
              onClick={onOpenBatchRun}
              className="cursor-pointer border-0 bg-transparent text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              View Batch Run →
            </button>
          </div>

          {latestSummary.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10 text-[12.5px] text-[var(--text-muted)]">
              Belum ada suite atau riwayat eksekusi pada periode ini.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border)]">
              {latestSummary.map((item) => {
                const passPct = item.runs > 0 ? Math.round((item.passed / item.runs) * 100) : 0;
                const isPassed = item.runs > 0 && item.failed === 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (onSelectSuite) {
                        onSelectSuite(item.id);
                        setScope('suite');
                      } else {
                        onOpenBatchRun();
                      }
                    }}
                    className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 px-2 py-3 text-left transition-colors hover:bg-[var(--bg-canvas)] ${
                      useSuiteScope && activeSuiteId === item.id ? 'bg-[var(--bg-subtle)]' : 'bg-transparent'
                    }`}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <GitBranch size={14} className="mt-0.5 shrink-0 text-[var(--text-muted)]" />
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.label}
                        </div>
                        <div className="text-[11.5px] text-[var(--text-muted)]">
                          {item.tcCount} TC · {item.runs} {item.runs === 1 ? 'run' : 'runs'}
                          {item.latestAt > 0 ? ` · last ${formatRelativeTime(item.latestAt)}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
                        {item.runs > 0 ? `${passPct}% pass` : '—'}
                      </span>
                      {item.runs === 0 ? (
                        <span className="pill-neutral">Untested</span>
                      ) : (
                        <span className={isPassed ? 'pill-passed' : 'pill-failed'}>
                          {isPassed ? 'Passed' : 'Failed'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Most Flaky / Failed Tests */}
        <div className="card flex flex-col !p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="!m-0 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--text-primary)]">
                Most Flaky Tests
                <InfoTooltip {...kpiTips.mostFlaky} />
              </h3>
              <p className="mt-0.5 mb-0 text-[11.5px] text-[var(--text-muted)]">
                {flakyTests.length} tests · {filteredRuns.filter((r) => r.status !== 'passed').length} failed incidents
              </p>
            </div>
            <div className="relative w-full max-w-[200px]">
              <Search
                size={13}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                value={flakySearch}
                onChange={(e) => setFlakySearch(e.target.value)}
                placeholder="Search tests..."
                className="!h-8 !pl-8 !text-[12px]"
              />
            </div>
          </div>

          {flakyTests.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10 text-[12.5px] text-[var(--text-muted)]">
              Tidak ada test flaky atau gagal pada periode ini.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border)]">
              {flakyTests.map((item, idx) => (
                <button
                  key={item.tcId}
                  type="button"
                  onClick={() => onSelectTestCase(item.tcId)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent py-3 text-left transition-colors hover:bg-[var(--bg-canvas)]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="w-4 shrink-0 text-[12px] tabular-nums text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {item.label}
                    </span>
                  </div>
                  <span className="pill-failed shrink-0 tabular-nums">
                    {item.rate.toFixed(1)}% {item.isFlaky ? 'flaky' : 'failed'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Daily Run Results (Stacked Bar) + Slowest Tests */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left: Daily Run Results */}
        <div className="card flex flex-col !p-5">
          <div className="mb-4 flex items-start justify-between gap-2">
            <div>
              <h3 className="!m-0 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--text-primary)]">
                Daily Run Results
                <InfoTooltip {...kpiTips.trend} />
              </h3>
              <p className="mt-0.5 mb-0 text-[12px] text-[var(--text-muted)]">
                {isId ? 'Jumlah Passed & Failed per tanggal' : 'Passed & Failed run counts per day'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3 text-[11.5px] text-[var(--text-muted)]">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#10b981]" />
                Passed
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#ef4444]" />
                Failed
              </span>
            </div>
          </div>

          {dailyData.length === 0 ? (
            <div className="flex h-[200px] items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg-canvas)] text-[12.5px] text-[var(--text-muted)]">
              {isId
                ? 'Jalankan test case untuk melihat hasil harian.'
                : 'Run test cases to see daily results.'}
            </div>
          ) : (
            <div
              className="relative flex h-[210px] items-end gap-2 border-b border-[var(--border)] px-2 pt-8 pb-2"
              onMouseLeave={() => setHoveredIdx(null)}
            >
              {/* Subtle horizontal reference lines */}
              <div className="pointer-events-none absolute inset-x-0 top-8 bottom-7 flex flex-col justify-between">
                <div className="border-t border-dashed border-[var(--border)]" />
                <div className="border-t border-dashed border-[var(--border)]" />
                <div className="border-t border-dashed border-[var(--border)]" />
              </div>

              {dailyData.map((d, i) => {
                const totalH = (d.total / maxDailyTotal) * 145;
                const passH = d.total > 0 ? (d.passed / d.total) * totalH : 0;
                const failH = d.total > 0 ? (d.failed / d.total) * totalH : 0;
                const isHover = hoveredIdx === i;
                return (
                  <div
                    key={d.dateKey}
                    className="relative z-10 flex flex-1 flex-col items-center justify-end gap-1.5"
                    onMouseEnter={() => setHoveredIdx(i)}
                  >
                    <div
                      className={`flex w-full max-w-[38px] flex-col overflow-hidden rounded-t-md transition-opacity ${
                        hoveredIdx !== null && !isHover ? 'opacity-55' : 'opacity-100'
                      }`}
                    >
                      {failH > 0 && (
                        <div className="w-full bg-[#ef4444]" style={{ height: `${Math.max(4, failH)}px` }} />
                      )}
                      {passH > 0 && (
                        <div className="w-full bg-[#10b981]" style={{ height: `${Math.max(4, passH)}px` }} />
                      )}
                    </div>
                    <span className="whitespace-nowrap text-[10.5px] font-medium text-[var(--text-muted)]">
                      {d.label}
                    </span>
                  </div>
                );
              })}

              {hovered && hoveredIdx !== null && (
                <div
                  className="pointer-events-none absolute top-0 z-20 w-[166px] rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-2.5 text-[12px]"
                  style={{
                    boxShadow: 'var(--shadow-popover)',
                    left:
                      dailyData.length > 1 && hoveredIdx >= dailyData.length / 2
                        ? 'auto'
                        : '12px',
                    right:
                      dailyData.length > 1 && hoveredIdx >= dailyData.length / 2
                        ? '12px'
                        : 'auto'
                  }}
                >
                  <div className="mb-1.5 font-semibold text-[var(--text-primary)]">
                    {hovered.label}
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <span className="h-2 w-2 rounded-full bg-[#10b981]" /> Passed
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {hovered.passed}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <span className="h-2 w-2 rounded-full bg-[#ef4444]" /> Failed
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {hovered.failed}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between border-t border-[var(--border)] pt-1 text-[11.5px]">
                    <span className="text-[var(--text-muted)]">
                      Total ({hovered.total > 0 ? Math.round((hovered.passed / hovered.total) * 100) : 0}%)
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      {hovered.total}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Slowest Tests */}
        <div className="card flex flex-col !p-5">
          <div className="mb-3">
            <h3 className="!m-0 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--text-primary)]">
              Slowest Tests
              <InfoTooltip {...kpiTips.slowest} />
            </h3>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--text-muted)]">
              {isId
                ? 'Rata-rata durasi eksekusi paling lama'
                : 'Highest average execution duration'}
            </p>
          </div>

          {slowestTests.length === 0 ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg-canvas)] py-10 text-[12.5px] text-[var(--text-muted)]">
              {isId ? 'Belum ada data durasi run.' : 'No run duration data yet.'}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {slowestTests.map((t, idx) => {
                const widthPct = Math.max(4, Math.round((t.avgMs / maxSlowMs) * 100));
                return (
                  <button
                    key={t.tcId}
                    type="button"
                    onClick={() => onSelectTestCase(t.tcId)}
                    className="group w-full cursor-pointer rounded-lg border-0 bg-transparent p-1.5 text-left transition-colors hover:bg-[var(--bg-canvas)]"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[12.5px]">
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="w-4 shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                          {idx + 1}
                        </span>
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {t.label}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[12px] font-semibold tabular-nums text-[var(--text-secondary)]">
                        {t.avgMs >= 1000 ? `${(t.avgMs / 1000).toFixed(1)}s` : `${Math.round(t.avgMs)}ms`}
                      </span>
                    </div>
                    <div className="ml-6 h-1.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className="h-full rounded-full bg-[var(--warn-solid)] transition-all duration-300"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
