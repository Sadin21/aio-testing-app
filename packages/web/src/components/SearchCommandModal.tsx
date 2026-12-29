import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  LayoutDashboard,
  ListChecks,
  Layers,
  History,
  Play,
  Clock,
  Settings,
  BookOpen,
  Code2,
  Download,
  X
} from 'lucide-react';
import type { TestCase } from '../types';

export type AppTab =
  | 'dashboard'
  | 'steps'
  | 'elements'
  | 'results'
  | 'batch'
  | 'schedules'
  | 'api'
  | 'export'
  | 'settings'
  | 'tutorial';

interface Props {
  open: boolean;
  onClose: () => void;
  testCases: TestCase[];
  onSelectTestCase: (tcId: string) => void;
  onSelectTab: (tab: AppTab) => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; group: string; icon: React.ReactNode }> = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: <LayoutDashboard size={14} /> },
  { id: 'steps', label: 'Steps', group: 'Workspace', icon: <ListChecks size={14} /> },
  { id: 'elements', label: 'Elements', group: 'Workspace', icon: <Layers size={14} /> },
  { id: 'results', label: 'Results & History', group: 'Insights', icon: <History size={14} /> },
  { id: 'batch', label: 'Batch Run', group: 'Explorer', icon: <Play size={14} /> },
  { id: 'schedules', label: 'Schedules & CI', group: 'Automation', icon: <Clock size={14} /> },
  { id: 'api', label: 'API Runner', group: 'Tools', icon: <Code2 size={14} /> },
  { id: 'export', label: 'Export & CI', group: 'Tools', icon: <Download size={14} /> },
  { id: 'settings', label: 'Settings & Env', group: 'General', icon: <Settings size={14} /> },
  { id: 'tutorial', label: 'Panduan', group: 'Help', icon: <BookOpen size={14} /> }
];

export function SearchCommandModal({
  open,
  onClose,
  testCases,
  onSelectTestCase,
  onSelectTab
}: Props) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const q = query.trim().toLowerCase();

  const filteredTabs = useMemo(
    () =>
      q
        ? NAV_ITEMS.filter(
            (n) => n.label.toLowerCase().includes(q) || n.group.toLowerCase().includes(q)
          )
        : NAV_ITEMS,
    [q]
  );

  const filteredTcs = useMemo(() => {
    const list = q
      ? testCases.filter(
          (tc) =>
            tc.name.toLowerCase().includes(q) ||
            (tc.scenarioCode || '').toLowerCase().includes(q) ||
            (tc.module || '').toLowerCase().includes(q)
        )
      : testCases;
    return list.slice(0, 12);
  }, [testCases, q]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-surface)]"
        style={{ boxShadow: 'var(--shadow-popover)' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-2.5">
          <Search size={15} className="shrink-0 text-[var(--text-muted)]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari test case, kode skenario, atau buka tab..."
            className="!border-0 !bg-transparent !p-0 !text-[13px] !shadow-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="icon-btn"
            aria-label="Tutup pencarian"
          >
            <X size={14} />
          </button>
        </div>

        <div className="max-h-[380px] overflow-y-auto p-2">
          {filteredTabs.length > 0 && (
            <div className="mb-2">
              <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Navigasi
              </div>
              <div className="flex flex-col gap-0.5">
                {filteredTabs.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      onClose();
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[13px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="text-[var(--text-muted)]">{item.icon}</span>
                      <span className="font-medium">{item.label}</span>
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">{item.group}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Test Cases ({filteredTcs.length})
            </div>
            {filteredTcs.length === 0 ? (
              <div className="px-2.5 py-4 text-center text-[12px] text-[var(--text-muted)]">
                Tidak ada test case yang cocok dengan "{query}"
              </div>
            ) : (
              <div className="flex flex-col gap-0.5">
                {filteredTcs.map((tc) => (
                  <button
                    key={tc.id}
                    type="button"
                    onClick={() => {
                      onSelectTestCase(tc.id);
                      onSelectTab('steps');
                      onClose();
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 bg-transparent px-2.5 py-2 text-left text-[12.5px] text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={`dot ${tc.lastRunStatus}`} />
                      <span className="truncate font-medium">
                        {tc.scenarioCode ? `${tc.scenarioCode} — ` : ''}
                        {tc.name}
                      </span>
                    </span>
                    {tc.lastRunStatus === 'passed' ? (
                      <span className="pill-passed">Passed</span>
                    ) : tc.lastRunStatus === 'failed' ? (
                      <span className="pill-failed">Failed</span>
                    ) : tc.lastRunStatus === 'blocked' ? (
                      <span className="pill-warn">Blocked</span>
                    ) : (
                      <span className="pill-neutral">Untested</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
          <span>Klik item untuk langsung membuka</span>
          <span className="rounded border border-[var(--border)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
            Esc
          </span>
        </div>
      </div>
    </div>
  );
}
