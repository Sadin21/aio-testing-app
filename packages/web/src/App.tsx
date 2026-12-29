import React, { useEffect, useState } from 'react';
import {
  Play,
  Square,
  Pause,
  Circle,
  Camera,
  Plus,
  Trash2,
  Database,
  Settings,
  ListChecks,
  History,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  XCircle,
  Clock,
  Layers,
  LogOut,
  Upload,
  LayoutDashboard,
  Search,
  Sun,
  Moon,
  ChevronsUpDown,
  BookOpen,
  Code2,
  PanelLeft,
  Folder,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Pencil,
  GripVertical,
  Download,
  FileSpreadsheet
} from 'lucide-react';
import { useWorkspaceStore } from './store';
import type { BrowserType, ExploratoryStatus, StepType, TestStep } from './types';
import { ElementsPanel } from './components/ElementsPanel';
import { SchedulesPanel } from './components/SchedulesPanel';
import { LoginScreen, type CurrentUser } from './components/AuthGate';
import { AppTour } from './components/AppTour';
import { EnvAutocompleteInput } from './components/EnvAutocompleteInput';
import { BatchRunPanel } from './components/BatchRunPanel';
import { StepDetailCard } from './components/StepDetailCard';
import { DashboardPanel } from './components/DashboardPanel';
import { SearchCommandModal, type AppTab } from './components/SearchCommandModal';
import { InlineEditableText } from './components/InlineEditableText';
import { CustomSelect } from './components/CustomSelect';
import { APP_LANGUAGES, FOLDER_ICONS, getUiStrings, isRtlLang, type AppLang } from './i18n';

const STEP_TYPES: StepType[] = [
  'navigate',
  'click',
  'input',
  'select',
  'toggle',
  'submit',
  'hover',
  'wait',
  'keypress',
  'scroll',
  'screenshot',
  'maximize_window',
  'file_upload',
  'api_request',
  'assert_visible',
  'assert_text',
  'assert_css',
  'assert_a11y',
  'assertion',
  'assert_url',
  'call_scenario'
];

export function App() {
  const {
    projects,
    activeProjectId,
    activeSuiteId,
    activeTestCaseId,
    dbStats,
    running,
    paused,
    liveResults,
    lastSummary,
    error,
    loadWorkspace,
    setActiveProject,
    setActiveSuite,
    setActiveTestCase,
    createProject,
    renameProject,
    deleteProject,
    updateProject,
    createTestCase,
    renameTestCase,
    updateTestCaseMeta,
    deleteTestCase,
    deleteTestCases,
    createSuite,
    renameSuite,
    deleteSuite,
    assignTestCaseSuite,
    assignTestCasesSuite,
    updateSteps,
    runActiveTestCase,
    pauseRun,
    resumeRun,
    stopRun,
    applyLiveProgress
  } = useWorkspaceStore();

  const [tab, setTab] = useState<AppTab>(() => {
    const validTabs = new Set<string>([
      'dashboard',
      'steps',
      'elements',
      'results',
      'batch',
      'schedules',
      'api',
      'export',
      'settings',
      'tutorial'
    ]);
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('tab');
      if (fromUrl && validTabs.has(fromUrl)) return fromUrl as AppTab;
      const saved = localStorage.getItem('aio_active_tab');
      if (saved && validTabs.has(saved)) return saved as AppTab;
    } catch {}
    return 'dashboard';
  });

  useEffect(() => {
    try {
      localStorage.setItem('aio_active_tab', tab);
      const params = new URLSearchParams(window.location.search);
      params.set('tab', tab);
      if (activeProjectId) params.set('project', activeProjectId);
      if (activeSuiteId) params.set('suite', activeSuiteId);
      if (activeTestCaseId) params.set('tc', activeTestCaseId);
      window.history.replaceState(null, '', `/?${params.toString()}`);
    } catch {}
  }, [tab, activeProjectId, activeSuiteId, activeTestCaseId]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('aio_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [showNewProjForm, setShowNewProjForm] = useState(false);
  const [suiteQuery, setSuiteQuery] = useState('');
  const [tcQueryBySuite, setTcQueryBySuite] = useState<Record<string, string>>({});
  const [collapsedSuites, setCollapsedSuites] = useState<Set<string>>(new Set());
  const collapseInitRef = React.useRef(false);

  useEffect(() => {
    if (collapseInitRef.current) return;
    if (!activeProjectId || !activeSuiteId) return;
    const proj = projects.find((p) => p.id === activeProjectId);
    if (!proj) return;
    const allIds = [...(proj.suites || []).map((s) => s.id), '__ungrouped__'];
    setCollapsedSuites(new Set(allIds.filter((id) => id !== activeSuiteId)));
    collapseInitRef.current = true;
  }, [projects, activeProjectId, activeSuiteId]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('aio_theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('aio_auth_token');
    } catch {
      return null;
    }
  });
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const authHeaders: Record<string, string> = authToken ? { Authorization: `Bearer ${authToken}` } : {};
  const [apiMethod, setApiMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [apiEndpoint, setApiEndpoint] = useState('https://httpbin.org/get');
  const [apiBody, setApiBody] = useState('');
  const [apiAuthType, setApiAuthType] = useState<'none' | 'bearer' | 'basic' | 'apikey'>('none');
  const [apiAuthValue, setApiAuthValue] = useState('');
  const [apiKeyName, setApiKeyName] = useState('X-API-Key');
  const [showScriptGuide, setShowScriptGuide] = useState(false);
  const [scriptMode, setScriptMode] = useState(false);
  const [apiResult, setApiResult] = useState<{
    status: number;
    statusText: string;
    durationMs: number;
    rawBody: string;
    error?: string;
    assertionResults: Array<{ id: string; passed: boolean; message: string }>;
  } | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [newProjName, setNewProjName] = useState('');
  const [newProjUrl, setNewProjUrl] = useState('https://example.com');
  const [newTcName, setNewTcName] = useState('');
  const [browser, setBrowser] = useState<BrowserType>('chromium');
  const [envKey, setEnvKey] = useState('');
  const [envVal, setEnvVal] = useState('');
  const [viewMode, setViewMode] = useState<'technical' | 'readable'>('technical');
  const [selectedStepIds, setSelectedStepIds] = useState<Set<string>>(new Set());
  const [selectedTcIds, setSelectedTcIds] = useState<Set<string>>(new Set());
  const [highlightedStepId, setHighlightedStepId] = useState<string | null>(null);
  const [expandedNoteStepId, setExpandedNoteStepId] = useState<string | null>(null);
  const [extractPath, setExtractPath] = useState('');
  const [extractEnvKey, setExtractEnvKey] = useState('');
  const [extractMsg, setExtractMsg] = useState<string | null>(null);
  const [lang, setLang] = useState<AppLang>('id');
  const [showTour, setShowTour] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aio_tour_done') !== '1';
    } catch {
      return false;
    }
  });
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderIcon, setNewFolderIcon] = useState(FOLDER_ICONS[0]);
  const [datasetText, setDatasetText] = useState('');
  const [datasetMsg, setDatasetMsg] = useState<string | null>(null);
  const t = getUiStrings(lang);
  const [recording, setRecording] = useState(false);
  const [extClients, setExtClients] = useState(0);
  const [devices, setDevices] = useState<Array<{ id: string; label: string }>>([]);
  const [authInfo, setAuthInfo] = useState<{ exists: boolean; cookieCount: number; originCount: number } | null>(null);
  const [authRoles, setAuthRoles] = useState<Array<{ role: string; cookieCount: number; originCount: number }>>([]);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [definedAuthRoles, setDefinedAuthRoles] = useState<Array<{ key: string; label?: string; description?: string }>>([]);
  const [newRoleKey, setNewRoleKey] = useState('');
  const [newRoleLabel, setNewRoleLabel] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [editingRoleKey, setEditingRoleKey] = useState<string | null>(null);
  const [editRoleKey, setEditRoleKey] = useState('');
  const [editRoleLabel, setEditRoleLabel] = useState('');
  const [editRoleDesc, setEditRoleDesc] = useState('');

  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((d: { authEnabled?: boolean }) => {
        const enabled = Boolean(d.authEnabled);
        setAuthEnabled(enabled);
        if (enabled && authToken) {
          fetch('/api/auth/me', { headers: { Authorization: `Bearer ${authToken}` } })
            .then((r) => r.json())
            .then((me: { success?: boolean; user?: CurrentUser }) => {
              if (me.success && me.user) setCurrentUser(me.user);
              else {
                localStorage.removeItem('aio_auth_token');
                setAuthToken(null);
              }
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, [authToken]);

  useEffect(() => {
    if (authEnabled && !authToken) return;
    void loadWorkspace();
    fetch('/api/devices')
      .then((r) => r.json())
      .then((d: { profiles?: Array<{ id: string; label: string }> }) => {
        if (d.profiles) setDevices(d.profiles);
      })
      .catch(() => {});
    fetch('/api/recorder/status')
      .then((r) => r.json())
      .then((d: { isRecording?: boolean; extensionClients?: number }) => {
        setRecording(Boolean(d.isRecording));
        setExtClients(d.extensionClients || 0);
      })
      .catch(() => {});

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { event: string; payload: Record<string, unknown> };
        if (msg.event === 'runner:step-progress' && msg.payload?.result) {
          applyLiveProgress(msg.payload.result as Parameters<typeof applyLiveProgress>[0]);
        } else if (msg.event === 'recorder:status-changed') {
          setRecording(Boolean(msg.payload?.isRecording));
        } else if (msg.event === 'recorder:clients-changed') {
          setExtClients(Number(msg.payload?.count || 0));
        } else if (msg.event === 'recorder:new-step' && msg.payload) {
          // Server already persists recorded steps directly to SQLite; just refresh workspace
          void useWorkspaceStore.getState().loadWorkspace();
        }
      } catch {
        // Ignore malformed WS frame
      }
    };
    return () => ws.close();
  }, [loadWorkspace, applyLiveProgress, authEnabled, authToken]);

  useEffect(() => {
    if (!activeProjectId) {
      setAuthInfo(null);
      setAuthRoles([]);
      return;
    }
    fetch(`/api/auth/${activeProjectId}/info`)
      .then((r) => r.json())
      .then((d: { exists?: boolean; cookieCount?: number; originCount?: number }) =>
        setAuthInfo({
          exists: Boolean(d.exists),
          cookieCount: d.cookieCount || 0,
          originCount: d.originCount || 0
        })
      )
      .catch(() => setAuthInfo(null));
    fetch(`/api/auth/${activeProjectId}/roles`)
      .then((r) => r.json())
      .then((d: {
        roles?: Array<{ role: string; cookieCount: number; originCount: number }>;
        definedRoles?: Array<{ key: string; label?: string; description?: string }>;
      }) => {
        setAuthRoles(Array.isArray(d.roles) ? d.roles : []);
        setDefinedAuthRoles(Array.isArray(d.definedRoles) ? d.definedRoles : []);
      })
      .catch(() => {
        setAuthRoles([]);
        setDefinedAuthRoles([]);
      });
  }, [activeProjectId, lastSummary]);

  const handleToggleRecord = async () => {
    if (!activeProject || !activeTestCase) return;
    if (recording) {
      await fetch('/api/recorder/stop', { method: 'POST' });
      setRecording(false);
      await loadWorkspace();
    } else {
      setTab('steps');
      const res = await fetch('/api/recorder/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          testCaseId: activeTestCase.id,
          browserType: browser,
          defaultUrl: activeTestCase.baseUrl || activeProject.baseUrl
        })
      });
      if (res.ok) setRecording(true);
    }
  };

  const handleCaptureShot = async () => {
    await fetch('/api/recorder/screenshot', { method: 'POST' });
  };

  const activeProject = projects.find((p) => p.id === activeProjectId) || null;
  const activeTestCase = activeProject?.testCases.find((tc) => tc.id === activeTestCaseId) || null;

  const handleAddStep = () => {
    if (!activeTestCase) return;
    const step: TestStep = {
      id: `st_${Math.random().toString(36).slice(2, 10)}`,
      testCaseId: activeTestCase.id,
      stepOrder: activeTestCase.steps.length + 1,
      type: 'click',
      selector: '',
      value: '',
      description: ''
    };
    void updateSteps(activeTestCase.id, [...activeTestCase.steps, step]);
  };

  const handleStepPatch = (stepId: string, patch: Partial<TestStep>) => {
    if (!activeTestCase) return;
    const next = activeTestCase.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
    void updateSteps(activeTestCase.id, next);
  };

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [dragStepIdx, setDragStepIdx] = useState<number | null>(null);
  const [dragOverStepIdx, setDragOverStepIdx] = useState<number | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2200);
  };

  const handleReorderSteps = (fromIdx: number, toIdx: number) => {
    if (!activeTestCase || fromIdx === toIdx) return;
    if (toIdx < 0 || toIdx >= activeTestCase.steps.length) return;
    const copy = [...activeTestCase.steps];
    const [item] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, item);
    void updateSteps(activeTestCase.id, copy).then(() => showToast('Data tersimpan'));
  };

  const handleDeleteStep = (stepId: string) => {
    if (!activeTestCase) return;
    setSelectedStepIds((prev) => {
      const next = new Set(prev);
      next.delete(stepId);
      return next;
    });
    void updateSteps(
      activeTestCase.id,
      activeTestCase.steps.filter((s) => s.id !== stepId)
    ).then(() => showToast('Data tersimpan'));
  };

  const handleBulkDeleteSteps = () => {
    if (!activeTestCase || selectedStepIds.size === 0) return;
    void updateSteps(
      activeTestCase.id,
      activeTestCase.steps.filter((s) => !selectedStepIds.has(s.id))
    ).then(() => showToast('Data tersimpan'));
    setSelectedStepIds(new Set());
  };

  const handleApplySelfHeal = (stepId: string, newSelector: string) => {
    if (!activeTestCase || !newSelector) return;
    const next = activeTestCase.steps.map((s) =>
      s.id === stepId
        ? {
            ...s,
            selector: newSelector,
            target: s.target
              ? { ...s.target, selectors: { ...(s.target.selectors || {}), primary: newSelector } }
              : { selectors: { primary: newSelector } }
          }
        : s
    );
    void updateSteps(activeTestCase.id, next);
  };

  const handleAddEnv = () => {
    if (!activeProject || !envKey.trim()) return;
    void updateProject({
      ...activeProject,
      environment: { ...activeProject.environment, [envKey.trim()]: envVal }
    });
    setEnvKey('');
    setEnvVal('');
  };

  const handleJumpToStep = (stepId: string) => {
    setTab('steps');
    setHighlightedStepId(stepId);
    setTimeout(() => {
      const row = document.getElementById(`step-row-${stepId}`);
      row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    setTimeout(() => setHighlightedStepId(null), 2500);
  };

  const handleExtractJsonVar = () => {
    if (!activeProject || !apiResult?.rawBody || !extractPath.trim() || !extractEnvKey.trim()) return;
    try {
      const parsed: unknown = JSON.parse(apiResult.rawBody);
      const parts = extractPath.trim().replace(/^\$\.?/, '').split('.').filter(Boolean);
      let cur: unknown = parsed;
      for (const p of parts) {
        if (cur && typeof cur === 'object' && p in (cur as Record<string, unknown>)) {
          cur = (cur as Record<string, unknown>)[p];
        } else {
          setExtractMsg(`Path "${extractPath}" tidak ditemukan pada response JSON.`);
          return;
        }
      }
      const valStr = typeof cur === 'object' ? JSON.stringify(cur) : String(cur ?? '');
      void updateProject({
        ...activeProject,
        environment: { ...activeProject.environment, [extractEnvKey.trim()]: valStr }
      });
      setExtractMsg(`Tersimpan: {{${extractEnvKey.trim()}}} = ${valStr.slice(0, 60)}`);
      setExtractPath('');
      setExtractEnvKey('');
    } catch {
      setExtractMsg('Response API bukan JSON valid.');
    }
  };

  const formatReadableStep = (st: TestStep): string => {
    if (st.description?.trim()) return st.description;
    switch (st.type) {
      case 'navigate':
        return `Buka halaman ${st.url || '{{BASE_URL}}'}`;
      case 'click':
        return `Klik elemen ${st.target?.text || st.selector || '(tanpa selector)'}`;
      case 'input':
        return `Ketik "${st.value || ''}" pada ${st.selector || 'input'}`;
      case 'select':
        return `Pilih opsi "${st.value || ''}" pada ${st.selector || 'dropdown'}`;
      case 'toggle':
        return `Ubah status centang ${st.selector || 'checkbox'} menjadi ${st.value || 'true'}`;
      case 'assert_visible':
        return `Pastikan ${st.selector || 'elemen'} terlihat di layar`;
      case 'assert_text':
        return `Pastikan teks "${st.value || ''}" muncul di ${st.selector || 'halaman'}`;
      case 'assert_css':
        return `Pastikan CSS ${st.value || ''} pada ${st.selector || 'halaman'}`;
      case 'assert_a11y':
        return `Audit aksesibilitas WCAG (axe-core) pada ${st.selector || 'seluruh halaman'}`;
      case 'api_request':
        return `Kirim HTTP ${st.selector || 'GET'} ke ${st.url || '{{BASE_URL}}'}`;
      case 'assert_url':
        return `Pastikan URL mengandung "${st.value || st.url || ''}"`;
      case 'wait':
        return `Tunggu ${st.value || '1000'} ms`;
      case 'screenshot':
        return 'Ambil tangkapan layar';
      case 'call_scenario':
        return `Jalankan scenario turunan (${st.calledScenarioId || '-'})`;
      default:
        return `${st.type} ${st.selector || st.value || ''}`.trim();
    }
  };

  const renderEnvBadges = (rawText?: string) => {
    if (!rawText || !activeProject) return null;
    const matches = Array.from(rawText.matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g));
    if (matches.length === 0) return null;
    const uniqueKeys = Array.from(new Set(matches.map((m) => m[1])));
    const env = activeProject.environment || {};
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
        {uniqueKeys.map((key) => {
          const exists = Object.prototype.hasOwnProperty.call(env, key) && env[key] !== '';
          const isSecret = /pass|secret|token|key|pin/i.test(key);
          const preview = exists
            ? isSecret
              ? '••••••'
              : String(env[key]).slice(0, 24)
            : 'belum diset di Settings & Env';
          return (
            <span
              key={key}
              title={exists ? `{{${key}}} valid (${isSecret ? 'disembunyikan' : env[key]})` : `{{${key}}} belum ada di Environment Variables`}
              className={exists ? 'pill-passed !py-0.5 !font-mono !text-[10.5px]' : 'pill-failed !py-0.5 !font-mono !text-[10.5px]'}
            >
              {exists ? '✓' : '⚠'} {`{{${key}}}`} → {preview}
            </span>
          );
        })}
      </div>
    );
  };

  const latestHistoryForActiveTc = activeTestCaseId
    ? activeProject?.runHistory?.find((h) => h.testCaseId === activeTestCaseId) || null
    : null;
  const effectiveSummary = lastSummary || latestHistoryForActiveTc;
  const displayedResults = running ? liveResults : (effectiveSummary?.stepResults || liveResults);

  const handleImportXlsx = async (file: File, targetSuiteId?: string | null) => {
    if (!activeProject) return;
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    const base64 = btoa(binary);
    const res = await fetch(`/api/projects/${activeProject.id}/import-xlsx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        base64,
        suiteId: targetSuiteId ?? null
      })
    });
    const data = (await res.json()) as { success?: boolean; importedCount?: number; error?: string };
    if (data.success) {
      const msg = `Berhasil import ${data.importedCount || 0} test case dari ${file.name}`;
      setExportMsg(msg);
      showToast(msg);
      await loadWorkspace();
    } else {
      setExportMsg(`Gagal import .xlsx: ${data.error || 'Unknown error'}`);
    }
  };

  if (authEnabled && !authToken) {
    return (
      <LoginScreen
        onLogin={(token, user) => {
          localStorage.setItem('aio_auth_token', token);
          setAuthToken(token);
          setCurrentUser(user);
          void loadWorkspace();
        }}
      />
    );
  }

  const tabLabelMap: Record<AppTab, string> = {
    dashboard: 'Dashboard',
    steps: t.steps,
    elements: t.elements,
    results: t.results,
    batch: 'Batch Run',
    schedules: t.schedules,
    api: 'API Runner',
    export: 'Export & CI',
    settings: t.settings,
    tutorial: t.guide
  };

  return (
    <div className="app-shell" dir={isRtlLang(lang) ? 'rtl' : 'ltr'}>
      <SearchCommandModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        testCases={activeProject?.testCases || []}
        onSelectTestCase={(id) => setActiveTestCase(id)}
        onSelectTab={(nextTab) => setTab(nextTab)}
      />
      {toastMsg && (
        <div
          className="fixed top-6 left-1/2 z-[9999] flex -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-[var(--success-border)] bg-[var(--bg-surface)] px-5 py-3 text-[14px] font-semibold text-[var(--text-primary)]"
          style={{ boxShadow: 'var(--shadow-popover)' }}
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={18} className="shrink-0 text-[var(--success)]" />
          <span>{toastMsg}</span>
        </div>
      )}
      {showTour && (
        <AppTour
          onClose={() => {
            try {
              localStorage.setItem('aio_tour_done', '1');
            } catch {}
            setShowTour(false);
          }}
        />
      )}
      <aside className="sidebar">
        {/* Project / Org Switcher Header (TestDino style) */}
        <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--border)] px-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--accent)] text-[12px] font-bold text-[var(--accent-fg)]">
              {(activeProject?.name || 'A').charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold leading-tight text-[var(--text-primary)]">
                {activeProject ? (
                  <InlineEditableText
                    value={activeProject.name}
                    onCommit={(next) => renameProject(activeProject.id, next)}
                    title="Klik untuk ubah nama project (simpan otomatis 5s setelah blur)"
                  />
                ) : (
                  'AIO Testing App'
                )}
              </div>
              <div className="text-[10.5px] text-[var(--text-muted)]">v0.2.0</div>
            </div>
          </div>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              className="icon-btn"
              title={showNewProjForm ? 'Tutup form project' : 'Tambah project baru'}
              onClick={() => setShowNewProjForm((prev) => !prev)}
            >
              <ChevronsUpDown size={14} />
            </button>
          </div>
        </div>

        {/* Scrollable Sidebar Body */}
        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-3.5">
          <div>
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="section-title !m-0">{t.projects}</span>
              <button
                type="button"
                className="icon-btn !p-1"
                title="Tambah Project"
                onClick={() => setShowNewProjForm((prev) => !prev)}
              >
                <Plus size={13} />
              </button>
            </div>
            {showNewProjForm && (
              <div className="form-stack mb-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-canvas)] p-2.5">
                <input
                  placeholder="Nama project..."
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                />
                <input
                  placeholder="Base URL (https://...)"
                  value={newProjUrl}
                  onChange={(e) => setNewProjUrl(e.target.value)}
                />
                <button
                  className="btn primary w-full"
                  onClick={() => {
                    if (!newProjName.trim()) return;
                    void createProject(newProjName, newProjUrl);
                    setNewProjName('');
                    setShowNewProjForm(false);
                  }}
                >
                  <Plus size={13} /> Tambah Project
                </button>
              </div>
            )}
            <ul className="list">
              {projects.map((p) => {
                const isActive = p.id === activeProjectId;
                return (
                  <li
                    key={p.id}
                    className={isActive ? 'active' : ''}
                    onClick={() => setActiveProject(p.id)}
                  >
                    <InlineEditableText
                      value={p.name}
                      editOnDoubleClick={!isActive}
                      onCommit={(next) => renameProject(p.id, next)}
                      className="flex-1"
                      title="Klik untuk ubah nama project (simpan 5s setelah blur)"
                    />
                    <button
                      className="icon-btn"
                      title="Hapus project"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteProject(p.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {activeProject && (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Outer Section: TEST SUITES */}
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <span className="section-title !m-0">
                  Test Suites ({(activeProject.suites || []).length})
                </span>
                {selectedTcIds.size > 0 && (
                  <button
                    className="btn danger !h-6 !px-2 !text-[10.5px]"
                    title={`Hapus ${selectedTcIds.size} test case terpilih`}
                    onClick={() => {
                      void deleteTestCases(Array.from(selectedTcIds));
                      setSelectedTcIds(new Set());
                    }}
                  >
                    <Trash2 size={11} /> {selectedTcIds.size}
                  </button>
                )}
              </div>

              {/* Bulk Move Selected TCs to Suite */}
              {selectedTcIds.size > 0 && (
                <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] p-1.5">
                  <select
                    className="!h-7 flex-1 !text-[11.5px]"
                    defaultValue=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      void assignTestCasesSuite(
                        Array.from(selectedTcIds),
                        val === '__ungrouped__' ? null : val
                      );
                      setSelectedTcIds(new Set());
                      e.target.value = '';
                    }}
                  >
                    <option value="">Move {selectedTcIds.size} TC ke suite...</option>
                    {(activeProject.suites || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    <option value="__ungrouped__">Ungrouped</option>
                  </select>
                </div>
              )}

              {/* Combined Search / Create Test Suite Input */}
              <div className="form-row !mb-2.5">
                <div className="relative flex-1">
                  <Search
                    size={12}
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    placeholder="Cari / buat test suite..."
                    className="!h-8 !pl-7 !text-[12px]"
                    value={suiteQuery}
                    onChange={(e) => setSuiteQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && suiteQuery.trim()) {
                        void createSuite(suiteQuery.trim());
                        setSuiteQuery('');
                      }
                    }}
                  />
                </div>
                <button
                  className="btn primary !h-8 !w-8 !shrink-0 !p-0"
                  title="Buat Test Suite baru"
                  onClick={() => {
                    if (!suiteQuery.trim()) return;
                    void createSuite(suiteQuery.trim());
                    setSuiteQuery('');
                  }}
                >
                  <Plus size={14} />
                </button>
              </div>

              {/* Test Suite Cards (each containing its own TEST CASE section) */}
              <div className="flex flex-col gap-2">
                {(() => {
                  const suites = activeProject.suites || [];
                  const suiteIds = new Set(suites.map((s) => s.id));
                  const qSuite = suiteQuery.trim().toLowerCase();
                  const groups = [
                    ...suites.map((s) => ({
                      id: s.id,
                      name: s.name,
                      isUngrouped: false,
                      items: activeProject.testCases.filter((tc) => tc.suiteId === s.id)
                    })),
                    {
                      id: '__ungrouped__',
                      name: 'Ungrouped',
                      isUngrouped: true,
                      items: activeProject.testCases.filter(
                        (tc) => !tc.suiteId || !suiteIds.has(tc.suiteId)
                      )
                    }
                  ]
                    .filter((g) => !g.isUngrouped || g.items.length > 0 || suites.length === 0)
                    .filter((g) => (!qSuite ? true : g.name.toLowerCase().includes(qSuite)));

                  if (groups.length === 0) {
                    return (
                      <div className="rounded-lg border border-dashed border-[var(--border)] px-3 py-4 text-center text-[11.5px] text-[var(--text-muted)]">
                        Suite &quot;{suiteQuery}&quot; belum ada. Klik <strong>+</strong> untuk membuatnya.
                      </div>
                    );
                  }

                  return groups.map((group) => {
                    const isCollapsed = collapsedSuites.has(group.id);
                    const passedCount = group.items.filter((tc) => tc.lastRunStatus === 'passed').length;
                    const failedCount = group.items.filter((tc) => tc.lastRunStatus === 'failed').length;
                    const tcQuery = tcQueryBySuite[group.id] || '';
                    const qTc = tcQuery.trim().toLowerCase();
                    const visibleItems = qTc
                      ? group.items.filter(
                          (tc) =>
                            tc.name.toLowerCase().includes(qTc) ||
                            (tc.scenarioCode || '').toLowerCase().includes(qTc)
                        )
                      : group.items;

                    const isActiveSuite = activeSuiteId === group.id;
                    return (
                      <div
                        key={group.id}
                        className={`rounded-lg border bg-[var(--bg-surface)] transition-colors ${
                          isActiveSuite ? 'border-[var(--border-strong)]' : 'border-[var(--border)]'
                        }`}
                      >
                        {/* Suite Header */}
                        <div
                          className={`flex cursor-pointer items-center justify-between gap-1.5 rounded-t-lg px-2 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] ${
                            isActiveSuite ? 'bg-[var(--bg-subtle)]' : ''
                          }`}
                          onClick={() => {
                            setActiveSuite(group.id);
                            setTab('dashboard');
                            setCollapsedSuites((prev) => {
                              const next = new Set(prev);
                              if (isActiveSuite) {
                                if (next.has(group.id)) next.delete(group.id);
                                else next.add(group.id);
                              } else {
                                next.delete(group.id);
                              }
                              return next;
                            });
                          }}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            {isCollapsed ? (
                              <ChevronRight size={13} className="shrink-0 text-[var(--text-muted)]" />
                            ) : (
                              <ChevronDown size={13} className="shrink-0 text-[var(--text-muted)]" />
                            )}
                            <Folder size={13} className="shrink-0 text-[var(--text-muted)]" />
                            <InlineEditableText
                              value={group.name}
                              onCommit={(next) => {
                                if (group.isUngrouped) {
                                  if (next === 'Ungrouped') return;
                                  return createSuite(
                                    next,
                                    undefined,
                                    group.items.map((tc) => tc.id)
                                  );
                                }
                                return renameSuite(group.id, next);
                              }}
                              className="flex-1"
                              title={
                                group.isUngrouped
                                  ? 'Klik untuk jadikan Test Suite baru (semua TC Ungrouped ikut dipindahkan)'
                                  : 'Klik untuk ubah nama suite (simpan 5s setelah blur)'
                              }
                            />
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="text-[10.5px] font-medium tabular-nums text-[var(--text-muted)]">
                              {group.items.length}
                            </span>
                            {passedCount > 0 && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-[#10b981]"
                                title={`${passedCount} passed`}
                              />
                            )}
                            {failedCount > 0 && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-[#ef4444]"
                                title={`${failedCount} failed`}
                              />
                            )}
                            {!group.isUngrouped && (
                              <button
                                type="button"
                                className="icon-btn !p-0.5 opacity-60 hover:opacity-100"
                                title="Hapus suite (TC pindah ke Ungrouped)"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void deleteSuite(group.id);
                                }}
                              >
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Inner Section: TEST CASES */}
                        {!isCollapsed && (
                          <div className="border-t border-[var(--border)] bg-[var(--bg-muted)] p-1.5">
                            <div className="mb-1.5 flex items-center justify-between px-1">
                              <label
                                className="inline-flex cursor-pointer items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]"
                                title={`Pilih semua test case di ${group.name}`}
                              >
                                <input
                                  type="checkbox"
                                  className="shrink-0"
                                  checked={
                                    group.items.length > 0 &&
                                    group.items.every((tc) => selectedTcIds.has(tc.id))
                                  }
                                  onChange={(e) => {
                                    setSelectedTcIds((prev) => {
                                      const next = new Set(prev);
                                      for (const tc of group.items) {
                                        if (e.target.checked) next.add(tc.id);
                                        else next.delete(tc.id);
                                      }
                                      return next;
                                    });
                                  }}
                                />
                                <span>Test Cases ({group.items.length})</span>
                              </label>
                              <label
                                className="inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[10px] font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                                title={`Import .xlsx langsung ke ${group.name}`}
                              >
                                <Upload size={10} /> Import
                                <input
                                  type="file"
                                  accept=".xlsx"
                                  style={{ display: 'none' }}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      void handleImportXlsx(
                                        f,
                                        group.isUngrouped ? null : group.id
                                      );
                                    }
                                    e.currentTarget.value = '';
                                  }}
                                />
                              </label>
                            </div>

                            {/* Combined Search / Create Test Case Input inside this Suite */}
                            <div className="mb-1.5 flex items-center gap-1">
                              <input
                                placeholder="Cari / tambah test case..."
                                className="!h-7 !text-[11.5px]"
                                value={tcQuery}
                                onChange={(e) =>
                                  setTcQueryBySuite((prev) => ({
                                    ...prev,
                                    [group.id]: e.target.value
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && tcQuery.trim()) {
                                    void createTestCase(
                                      tcQuery.trim(),
                                      '',
                                      group.isUngrouped ? null : group.id
                                    );
                                    setTcQueryBySuite((prev) => ({ ...prev, [group.id]: '' }));
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="btn primary !h-7 !w-7 !shrink-0 !p-0"
                                title={`Tambah test case di ${group.name}`}
                                onClick={() => {
                                  if (!tcQuery.trim()) return;
                                  void createTestCase(
                                    tcQuery.trim(),
                                    '',
                                    group.isUngrouped ? null : group.id
                                  );
                                  setTcQueryBySuite((prev) => ({ ...prev, [group.id]: '' }));
                                }}
                              >
                                <Plus size={12} />
                              </button>
                            </div>

                            <ul className="list">
                              {visibleItems.length === 0 ? (
                                <li className="!block cursor-default px-2 py-3 text-center text-[11px] font-normal text-[var(--text-muted)] hover:bg-transparent">
                                  <div className="mb-2">
                                    {qTc
                                      ? `Tidak ada TC cocok. Klik + untuk buat.`
                                      : 'Belum ada TC di suite ini.'}
                                  </div>
                                  {!qTc && (
                                    <label className="btn !h-7 !cursor-pointer !px-2.5 !text-[11px]">
                                      <Upload size={11} /> Import .xlsx
                                      <input
                                        type="file"
                                        accept=".xlsx"
                                        style={{ display: 'none' }}
                                        onChange={(e) => {
                                          const f = e.target.files?.[0];
                                          if (f) {
                                            void handleImportXlsx(
                                              f,
                                              group.isUngrouped ? null : group.id
                                            );
                                          }
                                          e.currentTarget.value = '';
                                        }}
                                      />
                                    </label>
                                  )}
                                </li>
                              ) : (
                                visibleItems.map((tc) => {
                                  const isActive = tc.id === activeTestCaseId;
                                  return (
                                    <li
                                      key={tc.id}
                                      className={isActive ? 'active' : ''}
                                      onClick={() => {
                                        setActiveTestCase(tc.id);
                                        if (tab === 'dashboard') setTab('steps');
                                      }}
                                    >
                                      <div className="tc-item">
                                        <input
                                          type="checkbox"
                                          className="shrink-0"
                                          checked={selectedTcIds.has(tc.id)}
                                          onClick={(e) => e.stopPropagation()}
                                          onChange={(e) => {
                                            setSelectedTcIds((prev) => {
                                              const next = new Set(prev);
                                              if (e.target.checked) next.add(tc.id);
                                              else next.delete(tc.id);
                                              return next;
                                            });
                                          }}
                                        />
                                        <span className={`dot ${tc.lastRunStatus}`} />
                                        {tc.lastRunStatus === 'out_of_scope' && (
                                          <span
                                            className="shrink-0 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700"
                                            title="Di luar cakupan pengujian otomatis (tidak dijalankan & tidak dihitung failed)"
                                          >
                                            OOS
                                          </span>
                                        )}
                                        <InlineEditableText
                                          value={tc.name}
                                          prefix={
                                            <span className="text-[var(--text-muted)]">
                                              {tc.scenarioCode}:
                                            </span>
                                          }
                                          editOnDoubleClick={!isActive}
                                          onCommit={(next) => renameTestCase(tc.id, next)}
                                          className="flex-1"
                                          title="Klik untuk ubah nama test case (simpan 5s setelah blur)"
                                        />
                                      </div>
                                      <button
                                        className="icon-btn shrink-0"
                                        title="Hapus test case"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedTcIds((prev) => {
                                            const next = new Set(prev);
                                            next.delete(tc.id);
                                            return next;
                                          });
                                          void deleteTestCase(tc.id);
                                        }}
                                      >
                                        <Trash2 size={12} />
                                      </button>
                                    </li>
                                  );
                                })
                              )}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Bottom User / DB Stats Footer */}
        <div className="stats-footer justify-between">
          <div className="flex min-w-0 items-center gap-2.5">
            {currentUser ? (
              <>
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--info-bg)] text-[11px] font-bold text-[var(--info)]">
                  {currentUser.username.slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                    {currentUser.username}
                  </div>
                  <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                    {currentUser.role}
                  </div>
                </div>
              </>
            ) : dbStats ? (
              <>
                <Database size={14} className="shrink-0 text-[var(--text-muted)]" />
                <span className="truncate">
                  {dbStats.projects}P · {dbStats.testCases}TC · {dbStats.testSteps}S
                </span>
              </>
            ) : null}
          </div>
          {authEnabled && currentUser && (
            <button
              className="icon-btn"
              title={`Logout (${currentUser.username})`}
              onClick={() => {
                localStorage.removeItem('aio_auth_token');
                setAuthToken(null);
                setCurrentUser(null);
              }}
            >
              <LogOut size={13} />
            </button>
          )}
        </div>
      </aside>

      <main className="workspace">
        {/* Global Topbar (TestDino style: Breadcrumb left, Search Ctrl+K + Theme Toggle right) */}
        <header className="topbar">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">
            <PanelLeft size={15} className="shrink-0 text-[var(--text-muted)]" />
            {activeProject ? (
              <InlineEditableText
                value={activeProject.name}
                onCommit={(next) => renameProject(activeProject.id, next)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                inputClassName="!h-7 !text-[13px] !min-w-[140px]"
                title="Klik untuk ubah nama project"
              />
            ) : (
              <span className="truncate text-[var(--text-muted)]">Workspace</span>
            )}
            <span className="text-[var(--text-muted)]">/</span>
            {activeProject && activeSuiteId ? (
              (() => {
                const activeSuite =
                  activeSuiteId === '__ungrouped__'
                    ? null
                    : (activeProject.suites || []).find((s) => s.id === activeSuiteId) || null;
                const suiteName = activeSuite?.name || 'Ungrouped';
                const ungroupedIds = activeProject.testCases
                  .filter(
                    (tc) =>
                      !tc.suiteId ||
                      !(activeProject.suites || []).some((s) => s.id === tc.suiteId)
                  )
                  .map((tc) => tc.id);
                return (
                  <InlineEditableText
                    value={suiteName}
                    onCommit={(next) => {
                      if (activeSuite) {
                        return renameSuite(activeSuite.id, next);
                      }
                      if (next === 'Ungrouped') return;
                      return createSuite(next, undefined, ungroupedIds);
                    }}
                    className="font-semibold text-[var(--text-primary)]"
                    inputClassName="!h-7 !text-[13px] !font-semibold !min-w-[150px]"
                    title="Klik untuk ubah nama test suite"
                  />
                );
              })()
            ) : (
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {tabLabelMap[tab]}
              </span>
            )}
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className={`ml-1.5 inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
                tab === 'dashboard'
                  ? 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  : 'border-transparent bg-transparent text-[var(--text-muted)] hover:border-[var(--border)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
              title="Buka Dashboard Suite"
            >
              <LayoutDashboard size={13} />
              <span className="hidden sm:inline">Dashboard</span>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              title={
                lang === 'id'
                  ? 'Download template Excel (Test Case atau Auth Role)'
                  : 'Download Excel template (Test Case or Auth Role)'
              }
            >
              <FileSpreadsheet size={13} className="shrink-0 text-[var(--success)]" />
              <span className="hidden md:inline">Download Template</span>
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 text-[12px] text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Search size={13} />
              <span className="hidden sm:inline">Search test cases...</span>
              <kbd className="rounded border border-[var(--border)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-muted)]">
                Ctrl+K
              </kbd>
            </button>

            <CustomSelect
              value={lang}
              onChange={(val) => setLang(val as AppLang)}
              title="Language (10 i18n)"
              align="right"
              className="w-[74px]"
              options={APP_LANGUAGES.map((l) => ({
                value: l.code,
                label: l.code.toUpperCase()
              }))}
            />

            <button
              type="button"
              className="icon-btn h-8 w-8 border border-[var(--border)] bg-[var(--bg-surface)]"
              title={theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
              onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            >
              {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
            </button>
          </div>
        </header>

        {/* Active TC Context Bar (shown outside Dashboard for fast actions) */}
        {tab !== 'dashboard' && (
          <div className="context-bar">
            <div className="min-w-0 flex-1">
              <h1 className="m-0 truncate text-[15px] font-semibold text-[var(--text-primary)]">
                {activeTestCase ? (
                  <InlineEditableText
                    value={activeTestCase.name}
                    prefix={<span className="text-[var(--text-muted)]">{activeTestCase.scenarioCode} —</span>}
                    onCommit={(next) => renameTestCase(activeTestCase.id, next)}
                    inputClassName="!h-7 !text-[14px] !font-semibold !min-w-[220px]"
                    title="Klik untuk ubah nama test case (simpan otomatis 5s setelah blur)"
                  />
                ) : activeProject ? (
                  <InlineEditableText
                    value={activeProject.name}
                    onCommit={(next) => renameProject(activeProject.id, next)}
                    inputClassName="!h-7 !text-[14px] !font-semibold !min-w-[180px]"
                    title="Klik untuk ubah nama project (simpan otomatis 5s setelah blur)"
                  />
                ) : (
                  'Pilih atau buat Project'
                )}
              </h1>
              {activeProject && <div className="subtitle truncate">{activeProject.baseUrl}</div>}
            </div>

            <div className="controls">
              {activeProject && activeTestCase && (
                <CustomSelect
                  value={activeTestCase.suiteId || ''}
                  onChange={(val) =>
                    void assignTestCaseSuite(activeTestCase.id, val || null)
                  }
                  title="Assign Test Case ke Test Suite"
                  className="max-w-[180px]"
                  options={[
                    { value: '', label: 'Ungrouped' },
                    ...(activeProject.suites || []).map((s) => ({
                      value: s.id,
                      label: s.name
                    }))
                  ]}
                />
              )}
              <CustomSelect
                value={browser}
                onChange={(val) => setBrowser(val as BrowserType)}
                disabled={running || recording}
                className="w-[122px]"
                options={[
                  { value: 'chromium', label: 'Chromium' },
                  { value: 'firefox', label: 'Firefox' },
                  { value: 'webkit', label: 'WebKit' }
                ]}
              />

              {activeProject && (
                <label
                  className="checkbox-row m-0 whitespace-nowrap !text-[12px]"
                  title="Centang untuk menampilkan jendela browser saat Run"
                >
                  <input
                    type="checkbox"
                    checked={!activeProject.settings.headless}
                    disabled={running || recording}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, headless: !e.target.checked }
                      })
                    }
                  />
                  Browser Tampil
                </label>
              )}

              <button
                className={recording ? 'btn danger' : 'btn'}
                disabled={!activeTestCase || running}
                onClick={() => void handleToggleRecord()}
                title={`Chrome Extension WS clients: ${extClients}`}
              >
                <Circle
                  size={11}
                  fill={recording ? 'currentColor' : '#ef4444'}
                  color={recording ? 'currentColor' : '#ef4444'}
                />
                {recording ? 'Stop Record' : 'Record'}
              </button>

              {recording && (
                <button className="btn" onClick={() => void handleCaptureShot()} title="Capture Screenshot">
                  <Camera size={14} />
                </button>
              )}

              {!running ? (
                <button
                  className="btn success"
                  disabled={!activeTestCase || activeTestCase.steps.length === 0}
                  title={
                    !activeTestCase
                      ? 'Pilih test case dulu'
                      : activeTestCase.steps.length === 0
                        ? 'Belum ada step — klik Record atau Tambah Step dulu'
                        : 'Jalankan test case'
                  }
                  onClick={() => {
                    setTab('results');
                    void runActiveTestCase(browser);
                  }}
                >
                  <Play size={13} /> Run
                </button>
              ) : (
                <>
                  {!paused ? (
                    <button className="btn" onClick={() => void pauseRun()}>
                      <Pause size={13} /> Pause
                    </button>
                  ) : (
                    <button className="btn success" onClick={() => void resumeRun()}>
                      <Play size={13} /> Resume
                    </button>
                  )}
                  <button className="btn danger" onClick={() => void stopRun()}>
                    <Square size={13} /> Stop
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {error && <div className="alert error">{error}</div>}

        {tab !== 'dashboard' && (
          <nav className="tabs">
            <button className={tab === 'steps' ? 'active' : ''} onClick={() => setTab('steps')}>
              <ListChecks size={14} /> {t.steps} ({activeTestCase?.steps.length || 0})
            </button>
            <button className={tab === 'elements' ? 'active' : ''} onClick={() => setTab('elements')}>
              <Layers size={14} /> {t.elements}
            </button>
            <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}>
              <History size={14} /> {t.results}
            </button>
            <button className={tab === 'batch' ? 'active' : ''} onClick={() => setTab('batch')}>
              <Play size={14} /> Batch Run
            </button>
            <button className={tab === 'schedules' ? 'active' : ''} onClick={() => setTab('schedules')}>
              <Clock size={14} /> {t.schedules}
            </button>
            <button className={tab === 'api' ? 'active' : ''} onClick={() => setTab('api')}>
              <Code2 size={14} /> API Runner
            </button>
            <button className={tab === 'export' ? 'active' : ''} onClick={() => setTab('export')}>
              <Download size={14} /> Export &amp; CI
            </button>
            <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
              <Settings size={14} /> {t.settings}
            </button>
            <button className={tab === 'tutorial' ? 'active' : ''} onClick={() => setTab('tutorial')}>
              <BookOpen size={14} /> {t.guide}
            </button>
          </nav>
        )}

        <section className="content">
          {tab === 'dashboard' && activeProject && (
            <DashboardPanel
              project={activeProject}
              activeSuiteId={activeSuiteId}
              lang={lang}
              onSelectSuite={(sId) => setActiveSuite(sId)}
              onRefresh={() => void loadWorkspace()}
              onOpenBatchRun={() => setTab('batch')}
              onSelectTestCase={(tcId) => {
                setActiveTestCase(tcId);
                setTab('steps');
              }}
            />
          )}
          {tab === 'dashboard' && !activeProject && (
            <div className="card mx-auto max-w-[520px] py-12 text-center">
              <h3 className="!mb-2">Belum ada project dipilih</h3>
              <p className="muted mb-4">Klik ikon + di sidebar kiri untuk membuat project pertamamu.</p>
              <button className="btn primary" onClick={() => setShowNewProjForm(true)}>
                <Plus size={14} /> Buat Project Pertama
              </button>
            </div>
          )}
          {tab === 'steps' && activeProject && !activeTestCase && (
            <div className="card mx-auto max-w-[520px] py-12 text-center">
              <h3 className="!mb-2">Belum ada Test Case di suite ini</h3>
              <p className="muted mb-0">
                Tambahkan test case lewat kolom <strong>Cari / tambah test case...</strong> di dalam suite pada sidebar kiri.
              </p>
            </div>
          )}
          {tab === 'steps' && activeTestCase && (
            <div className="panel">
              <div className="panel-header">
                <h3>Test Steps (F-01, F-05 call_scenario, F-06 Exploratory)</h3>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    className={scriptMode ? 'btn primary' : 'btn'}
                    onClick={() => setScriptMode(!scriptMode)}
                    title="Toggle Visual Mode ↔ Script Mode"
                  >
                    {scriptMode ? 'Visual Mode' : 'Script Mode'}
                  </button>
                  <button
                    className="btn"
                    title="Auto-generate negative / boundary / security test scenarios from elements"
                    onClick={() => {
                      if (!activeProject || !activeTestCase) return;
                      void fetch(`/api/projects/${activeProject.id}/generate-scenarios`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...authHeaders },
                        body: JSON.stringify({ testCaseId: activeTestCase.id })
                      })
                        .then((r) => r.json())
                        .then(() => void loadWorkspace());
                    }}
                  >
                    + Variasi
                  </button>
                  <button
                    className={viewMode === 'readable' ? 'btn primary' : 'btn'}
                    onClick={() => setViewMode(viewMode === 'technical' ? 'readable' : 'technical')}
                    title="Switch Human-Readable vs Technical DOM view"
                  >
                    {viewMode === 'readable' ? 'Readable (QA)' : 'Technical (DOM)'}
                  </button>
                  {selectedStepIds.size > 0 && (
                    <button className="btn danger" onClick={handleBulkDeleteSteps}>
                      <Trash2 size={13} /> Hapus ({selectedStepIds.size})
                    </button>
                  )}
                  <button className="btn primary" onClick={handleAddStep}>
                    <Plus size={14} /> Tambah Step
                  </button>
                </div>
              </div>
              {(() => {
                const rawVps = Array.isArray(activeTestCase.meta?.viewports)
                  ? (activeTestCase.meta?.viewports as string[])
                  : ['desktop'];
                const selectedVps = new Set(rawVps.map((v) => String(v).toLowerCase()));
                const vpOptions = [
                  { key: 'desktop', label: 'Desktop (1280×720)' },
                  { key: 'tablet', label: 'Tablet (768×1024)' },
                  { key: 'mobile', label: 'Mobile (375×812)' }
                ];
                const toggleVp = (key: string) => {
                  const next = new Set(selectedVps);
                  if (next.has(key)) {
                    if (next.size <= 1) return; // Keep at least 1 viewport selected
                    next.delete(key);
                  } else {
                    next.add(key);
                  }
                  void updateTestCaseMeta(activeTestCase.id, {
                    viewports: Array.from(next),
                    ...(activeTestCase.lastRunStatus === 'out_of_scope' ||
                    activeTestCase.meta?.outOfScope === true
                      ? { outOfScope: false }
                      : {})
                  }).then(() => showToast('Data tersimpan'));
                };
                const isOos =
                  activeTestCase.lastRunStatus === 'out_of_scope' ||
                  activeTestCase.meta?.outOfScope === true;
                return (
                  <div className="mb-3 flex flex-col gap-2">
                    {isOos && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] px-3 py-2 text-[12px] text-[var(--info)]">
                        <span>
                          Test case ini sedang berstatus <strong>OUT_OF_SCOPE</strong>, jadi Playwright otomatis melewatinya (0ms).
                        </span>
                        <button
                          type="button"
                          className="btn primary !h-7 !px-2.5 !text-[11.5px]"
                          onClick={() => {
                            void updateTestCaseMeta(activeTestCase.id, {
                              outOfScope: false
                            }).then(() => showToast('Status diaktifkan — siap dijalankan'));
                          }}
                        >
                          Aktifkan Test Case
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2">
                      <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                        Viewport Uji:
                      </span>
                      {vpOptions.map((vp) => (
                        <label key={vp.key} className="checkbox-row m-0 !text-[12px]">
                          <input
                            type="checkbox"
                            checked={selectedVps.has(vp.key)}
                            onChange={() => toggleVp(vp.key)}
                          />
                          <span>{vp.label}</span>
                        </label>
                      ))}
                      {selectedVps.size > 1 && (
                        <span className="pill-info !py-0.5 !text-[10.5px]">
                          Auto-run {selectedVps.size}× saat Run / Batch Run
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2">
                      <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                        Auth Role:
                      </span>
                      <input
                        type="text"
                        list="aio-auth-role-list"
                        className="!h-7 w-[170px] rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 text-[12px]"
                        placeholder="default / admin / none"
                        value={typeof activeTestCase.meta?.authRole === 'string' ? activeTestCase.meta.authRole : ''}
                        onChange={(e) => {
                          const val = e.target.value.trim().toLowerCase();
                          void updateTestCaseMeta(activeTestCase.id, {
                            authRole: val || undefined
                          });
                        }}
                      />
                      <datalist id="aio-auth-role-list">
                        <option value="default">default</option>
                        <option value="none">none (tanpa login)</option>
                        {Array.from(
                          new Map<string, string>([
                            ...definedAuthRoles.map((r): [string, string] => [r.key, r.label || r.key]),
                            ...authRoles
                              .filter((r) => r.role !== 'default')
                              .map((r): [string, string] => [r.role, r.role])
                          ]).entries()
                        ).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </datalist>
                      <label className="checkbox-row m-0 !text-[12px]">
                        <input
                          type="checkbox"
                          checked={activeTestCase.meta?.saveAuthSession === true}
                          onChange={(e) => {
                            void updateTestCaseMeta(activeTestCase.id, {
                              saveAuthSession: e.target.checked
                            }).then(() => showToast('Pengaturan AuthRole tersimpan'));
                          }}
                        />
                        <span>Simpan Sesi Role</span>
                      </label>
                      {(() => {
                        const curRole =
                          typeof activeTestCase.meta?.authRole === 'string'
                            ? activeTestCase.meta.authRole.trim().toLowerCase()
                            : '';
                        if (curRole === 'none' || curRole === 'guest' || curRole === 'anonymous') {
                          return <span className="pill-info !py-0.5 !text-[10.5px]">Tanpa sesi login</span>;
                        }
                        if (curRole && curRole !== 'default') {
                          const found = authRoles.find((r) => r.role === curRole);
                          return (
                            <span className="pill-info !py-0.5 !text-[10.5px]">
                              {found ? `Sesi tersimpan (${found.cookieCount} cookies)` : 'Sesi belum disimpan'}
                            </span>
                          );
                        }
                        return null;
                      })()}
                    </div>
                    {effectiveSummary?.securityFindings && effectiveSummary.securityFindings.length > 0 && (
                      <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px]">
                        <div className="mb-1.5 font-semibold text-amber-700 dark:text-amber-300">
                          Security Findings ({effectiveSummary.securityFindings.length})
                        </div>
                        <div className="flex max-h-[140px] flex-col gap-1 overflow-auto">
                          {effectiveSummary.securityFindings.map((f, idx) => (
                            <div key={`${f.category}-${f.title}-${idx}`} className="text-[11.5px] leading-snug">
                              <span
                                className={
                                  f.severity === 'high'
                                    ? 'mr-1.5 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white'
                                    : f.severity === 'medium'
                                      ? 'mr-1.5 rounded bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white'
                                      : 'mr-1.5 rounded bg-slate-500 px-1.5 py-0.5 text-[10px] font-bold text-white'
                                }
                              >
                                {f.severity.toUpperCase()}
                              </span>
                              <span className="mr-1 font-mono text-[10.5px] opacity-75">[{f.category}]</span>
                              <strong>{f.title}</strong> — {f.detail}
                              {f.url ? <span className="ml-1 font-mono text-[10.5px] opacity-70">({f.url})</span> : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
              {scriptMode ? (
                <pre className="code max-h-[420px] overflow-auto rounded-lg p-3.5 leading-relaxed">{`import { test, expect } from '@playwright/test';

test('${activeTestCase.scenarioCode}: ${activeTestCase.name.replace(/'/g, "\\'")}', async ({ page }) => {
${activeTestCase.steps
  .map((s) => {
    if (s.type === 'navigate') return `  await page.goto('${s.url || '{{BASE_URL}}'}');`;
    if (s.type === 'click') return `  await page.locator('${s.selector || ''}').click();`;
    if (s.type === 'input') return `  await page.locator('${s.selector || ''}').fill('${s.value || ''}');`;
    if (s.type === 'select') return `  await page.locator('${s.selector || ''}').selectOption('${s.value || ''}');`;
    if (s.type === 'file_upload') return `  await page.locator('${s.selector || 'input[type="file"]'}').setInputFiles('_uploads/${s.value || 'file.png'}');`;
    if (s.type === 'assert_visible') return `  await expect(page.locator('${s.selector || ''}')).toBeVisible();`;
    if (s.type === 'assert_text') return `  await expect(page.locator('${s.selector || ''}')).toContainText('${s.value || ''}');`;
    if (s.type === 'assert_url') return `  await expect(page).toHaveURL(/${s.value || ''}/);`;
    return `  // [${s.type}] ${s.selector || s.url || ''} ${s.value || ''}`.trimEnd();
  })
  .join('\n')}
});`}</pre>
              ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 28 }}>
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={
                          activeTestCase.steps.length > 0 &&
                          selectedStepIds.size === activeTestCase.steps.length
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedStepIds(new Set(activeTestCase.steps.map((s) => s.id)));
                          } else {
                            setSelectedStepIds(new Set());
                          }
                        }}
                      />
                    </th>
                    <th>#</th>
                    <th>Type</th>
                    <th>{viewMode === 'readable' ? 'Langkah (Readable QA)' : 'Selector / URL / Target'}</th>
                    <th>Value / Expected</th>
                    <th>Exploratory</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {activeTestCase.steps.map((st, idx) => (
                    <React.Fragment key={st.id}>
                    <tr
                      id={`step-row-${st.id}`}
                      draggable
                      onDragStart={(e) => {
                        setDragStepIdx(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverStepIdx !== idx) setDragOverStepIdx(idx);
                      }}
                      onDragLeave={() => {
                        if (dragOverStepIdx === idx) setDragOverStepIdx(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from =
                          dragStepIdx !== null
                            ? dragStepIdx
                            : Number(e.dataTransfer.getData('text/plain'));
                        setDragStepIdx(null);
                        setDragOverStepIdx(null);
                        if (Number.isInteger(from) && from >= 0) {
                          handleReorderSteps(from, idx);
                        }
                      }}
                      onDragEnd={() => {
                        setDragStepIdx(null);
                        setDragOverStepIdx(null);
                      }}
                      className={`transition-colors ${
                        dragStepIdx === idx ? 'opacity-45' : ''
                      } ${
                        dragOverStepIdx === idx && dragStepIdx !== idx
                          ? '!border-t-2 !border-t-[var(--accent)] bg-[var(--bg-subtle)]'
                          : ''
                      }`}
                      style={
                        highlightedStepId === st.id
                          ? { background: 'var(--danger-bg)', outline: '1px solid var(--danger-border)' }
                          : undefined
                      }
                    >
                      <td>
                        <input
                          type="checkbox"
                          style={{ width: 'auto' }}
                          checked={selectedStepIds.has(st.id)}
                          onChange={(e) => {
                            setSelectedStepIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(st.id);
                              else next.delete(st.id);
                              return next;
                            });
                          }}
                        />
                      </td>
                      <td>{idx + 1}</td>
                      <td>
                        <select
                          value={st.type}
                          onChange={(e) => handleStepPatch(st.id, { type: e.target.value as StepType })}
                        >
                          {STEP_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {viewMode === 'readable' ? (
                          <div className="text-[12px] text-[var(--text-primary)]">{formatReadableStep(st)}</div>
                        ) : st.type === 'call_scenario' ? (
                          <select
                            value={st.calledScenarioId || ''}
                            onChange={(e) =>
                              handleStepPatch(st.id, { calledScenarioId: e.target.value })
                            }
                          >
                            <option value="">-- Pilih Scenario --</option>
                            {activeProject?.testCases
                              .filter((tc) => tc.id !== activeTestCase.id)
                              .map((tc) => (
                                <option key={tc.id} value={tc.id}>
                                  {tc.scenarioCode}: {tc.name}
                                </option>
                              ))}
                          </select>
                        ) : st.type === 'navigate' ? (
                          <div>
                            <EnvAutocompleteInput
                              placeholder="https://... atau {{BASE_URL}}"
                              value={st.url || ''}
                              env={activeProject?.environment || {}}
                              onChange={(val) => handleStepPatch(st.id, { url: val })}
                            />
                            {renderEnvBadges(st.url)}
                          </div>
                        ) : (
                          <input
                            placeholder="CSS / ARIA / XPath selector..."
                            value={st.selector || ''}
                            onChange={(e) => handleStepPatch(st.id, { selector: e.target.value })}
                          />
                        )}
                      </td>
                      <td>
                        <EnvAutocompleteInput
                          placeholder="Value / text / ms... (ketik {{ untuk env)"
                          value={st.value || ''}
                          env={activeProject?.environment || {}}
                          onChange={(val) => handleStepPatch(st.id, { value: val })}
                        />
                        {renderEnvBadges(st.value)}
                      </td>
                      <td>
                        <select
                          value={st.exploratoryStatus || ''}
                          onChange={(e) =>
                            handleStepPatch(st.id, {
                              exploratoryStatus: (e.target.value || null) as ExploratoryStatus | null
                            })
                          }
                        >
                          <option value="">-</option>
                          <option value="passed">passed</option>
                          <option value="failed">failed</option>
                          <option value="blocked">blocked</option>
                          <option value="out_of_scope">out_of_scope</option>
                        </select>
                      </td>
                      <td className="actions-cell">
                        <div className="inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Catatan Exploratory (Expected vs Actual & Bug Note)"
                            onClick={() =>
                              setExpandedNoteStepId(expandedNoteStepId === st.id ? null : st.id)
                            }
                          >
                            {expandedNoteStepId === st.id ? (
                              <ChevronDown size={14} />
                            ) : (
                              <ChevronRight size={14} />
                            )}
                          </button>
                          <span
                            className="icon-btn cursor-grab active:cursor-grabbing"
                            title="Tahan & geser ke atas/bawah untuk ubah urutan step"
                          >
                            <GripVertical size={14} />
                          </span>
                          <button
                            type="button"
                            className="icon-btn hover:!text-[var(--danger)]"
                            title="Hapus step"
                            onClick={() => handleDeleteStep(st.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                        {expandedNoteStepId === st.id && (
                      <tr>
                        <td colSpan={7} className="bg-[var(--bg-muted)] p-3">
                          <div className="grid-2" style={{ marginBottom: 0 }}>
                            <label>
                              Expected Result (Step #{idx + 1})
                              <input
                                placeholder="Hasil yang diharapkan..."
                                value={st.expectedStepResult || ''}
                                onChange={(e) =>
                                  handleStepPatch(st.id, { expectedStepResult: e.target.value })
                                }
                              />
                            </label>
                            <label>
                              Actual Result
                              <input
                                placeholder="Hasil aktual saat pengujian..."
                                value={typeof st.raw?.actualResult === 'string' ? st.raw.actualResult : ''}
                                onChange={(e) =>
                                  handleStepPatch(st.id, {
                                    raw: { ...(st.raw || {}), actualResult: e.target.value }
                                  })
                                }
                              />
                            </label>
                          </div>
                          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 8, color: '#94a3b8' }}>
                            Bug Note / Catatan Exploratory
                            <input
                              placeholder="Catat temuan bug atau observasi QA di sini..."
                              value={typeof st.raw?.bugNote === 'string' ? st.raw.bugNote : ''}
                              onChange={(e) =>
                                handleStepPatch(st.id, {
                                  raw: { ...(st.raw || {}), bugNote: e.target.value }
                                })
                              }
                            />
                          </label>
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
              )}
            </div>
          )}

          {tab === 'elements' && activeProject && (
            <ElementsPanel
              projectId={activeProject.id}
              testCases={activeProject.testCases || []}
              authHeaders={authHeaders}
              onChanged={() => void loadWorkspace()}
            />
          )}

          {tab === 'batch' && activeProject && (
            <BatchRunPanel
              projectId={activeProject.id}
              suites={activeProject.suites || []}
              activeSuiteId={activeSuiteId}
              onSuiteFilterChange={(sf) => {
                if (sf === 'all') setActiveSuite(null);
                else if (sf === 'ungrouped') setActiveSuite('__ungrouped__');
                else setActiveSuite(sf);
              }}
              testCases={activeProject.testCases || []}
              runHistory={activeProject.runHistory || []}
              authHeaders={authHeaders}
              onBatchDone={() => void loadWorkspace()}
              onJumpToStep={(tcId, stepId) => {
                setActiveTestCase(tcId);
                handleJumpToStep(stepId);
              }}
              onRunSingle={(tcId) => {
                setActiveTestCase(tcId);
                setTab('results');
                setTimeout(() => void runActiveTestCase(browser), 50);
              }}
            />
          )}

          {tab === 'schedules' && activeProject && (
            <SchedulesPanel
              projectId={activeProject.id}
              testCases={activeProject.testCases || []}
              authHeaders={authHeaders}
              onRan={() => void loadWorkspace()}
            />
          )}

          {tab === 'results' && (
            <div className="panel">
              <div className="panel-header">
                <h3>
                  Hasil Eksekusi {running ? '(Sedang berjalan...)' : effectiveSummary ? `(${effectiveSummary.status.toUpperCase()} · ${effectiveSummary.durationMs}ms)` : ''}
                </h3>
              </div>
              {displayedResults.length === 0 ? (
                <p className="muted">Belum ada hasil run. Klik tombol Run untuk mengeksekusi scenario via Playwright.</p>
              ) : (
                <ul className="result-list">
                  {displayedResults.map((r) => (
                    <li key={r.stepId} className={`result-item ${r.status}`}>
                      <div className="result-head">
                        {r.status === 'passed' ? (
                          <CheckCircle2 size={15} />
                        ) : r.status === 'failed' ? (
                          <XCircle size={15} />
                        ) : (
                          <Clock size={15} />
                        )}
                        <strong>
                          Step {r.stepOrder}: {r.type}
                        </strong>
                        <span className="muted">{r.durationMs}ms</span>
                        {r.selectorType && <span className="badge">{r.selectorType}</span>}
                        {r.selfHealed && r.usedSelector && (
                          <button
                            className="btn"
                            style={{
                              padding: '3px 8px',
                              fontSize: 11,
                              borderColor: 'rgba(245, 158, 11, 0.6)',
                              color: '#fcd34d'
                            }}
                            onClick={() => handleApplySelfHeal(r.stepId, r.usedSelector!)}
                          >
                            Self-Healed · Simpan Permanen
                          </button>
                        )}
                        {r.status === 'failed' && (
                          <button
                            className="btn"
                            style={{ marginLeft: 'auto', padding: '3px 8px', fontSize: 11 }}
                            onClick={() => handleJumpToStep(r.stepId)}
                          >
                            Go to Step #{r.stepOrder}
                          </button>
                        )}
                      </div>
                      {r.usedSelector && <div className="code">{r.usedSelector}</div>}
                      {r.error && <div className="error-text">{r.error}</div>}
                      <StepDetailCard result={r} />
                      {r.screenshotFile && activeProject && (
                        <img
                          className="shot"
                          src={`/api/artifacts/${activeProject.id}/screenshots/${r.screenshotFile}`}
                          alt={`Step ${r.stepOrder} screenshot`}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {lastSummary?.videoFile && activeProject && (
                <div className="video-box">
                  <h4>Rekaman Video</h4>
                  <video
                    controls
                    src={`/api/artifacts/${activeProject.id}/videos/${lastSummary.videoFile}`}
                  />
                </div>
              )}

              {activeProject && activeTestCase && (
                <div className="mt-4 border-t border-[var(--border)] pt-3">
                  <h4 className="!mb-2">Data-Driven Loop Runner (JSON Array)</h4>
                  <div className="form-row !items-start">
                    <textarea
                      rows={3}
                      className="flex-1 font-mono !text-[11.5px]"
                      placeholder='[{"USERNAME":"user1","PASS":"123"},{"USERNAME":"user2","PASS":"456"}]'
                      value={datasetText}
                      onChange={(e) => setDatasetText(e.target.value)}
                    />
                    <button
                      className="btn success"
                      onClick={() => {
                        try {
                          const rows = JSON.parse(datasetText) as Array<Record<string, string>>;
                          if (!Array.isArray(rows) || rows.length === 0) throw new Error('Must be non-empty array');
                          setDatasetMsg('Menjalankan dataset...');
                          void fetch('/api/run-dataset', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', ...authHeaders },
                            body: JSON.stringify({
                              projectId: activeProject.id,
                              testCaseId: activeTestCase.id,
                              rows
                            })
                          })
                            .then((r) => r.json())
                            .then((d: { success?: boolean; totalRows?: number; status?: string }) => {
                              setDatasetMsg(
                                d.success
                                  ? `Selesai (${d.totalRows} baris): ${d.status?.toUpperCase()}`
                                  : 'Gagal menjalankan dataset'
                              );
                              void loadWorkspace();
                            });
                        } catch {
                          setDatasetMsg('Format harus berupa JSON array valid.');
                        }
                      }}
                    >
                      Run Dataset
                    </button>
                  </div>
                  {datasetMsg && <div className="muted">{datasetMsg}</div>}
                </div>
              )}
            </div>
          )}

          {tab === 'api' && activeProject && (
            <div className="panel">
              <h3>API Testing Runner (F-16)</h3>
              <div className="form-row">
                <select
                  style={{ width: 110 }}
                  value={apiMethod}
                  onChange={(e) => setApiMethod(e.target.value as typeof apiMethod)}
                >
                  <option>GET</option>
                  <option>POST</option>
                  <option>PUT</option>
                  <option>PATCH</option>
                  <option>DELETE</option>
                </select>
                <input
                  placeholder="https://api.example.com/..."
                  value={apiEndpoint}
                  onChange={(e) => setApiEndpoint(e.target.value)}
                />
                <button
                  className="btn success"
                  onClick={() => {
                    void fetch('/api/api-runner/execute', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json', ...authHeaders },
                      body: JSON.stringify({
                        projectId: activeProject.id,
                        spec: {
                          method: apiMethod,
                          endpoint: apiEndpoint,
                          headers:
                            apiAuthType === 'bearer' && apiAuthValue
                              ? [{ key: 'Authorization', value: `Bearer ${apiAuthValue}`, enabled: true }]
                              : apiAuthType === 'basic' && apiAuthValue
                                ? [{ key: 'Authorization', value: `Basic ${btoa(apiAuthValue)}`, enabled: true }]
                                : apiAuthType === 'apikey' && apiAuthValue
                                  ? [{ key: apiKeyName || 'X-API-Key', value: apiAuthValue, enabled: true }]
                                  : [],
                          bodyType: apiBody.trim() ? 'json' : 'none',
                          bodyContent: apiBody
                        }
                      })
                    })
                      .then((r) => r.json())
                      .then((d: { result?: typeof apiResult }) => setApiResult(d.result || null));
                  }}
                >
                  Send
                </button>
              </div>
              <div className="form-row" style={{ alignItems: 'center', marginBottom: 10 }}>
                <span className="muted">Auth:</span>
                <select
                  style={{ width: 130 }}
                  value={apiAuthType}
                  onChange={(e) => setApiAuthType(e.target.value as typeof apiAuthType)}
                >
                  <option value="none">No Auth</option>
                  <option value="bearer">Bearer Token</option>
                  <option value="basic">Basic Auth</option>
                  <option value="apikey">API Key</option>
                </select>
                {apiAuthType === 'apikey' && (
                  <input
                    style={{ width: 130 }}
                    placeholder="Header Name"
                    value={apiKeyName}
                    onChange={(e) => setApiKeyName(e.target.value)}
                  />
                )}
                {apiAuthType !== 'none' && (
                  <input
                    placeholder={
                      apiAuthType === 'bearer'
                        ? 'Token atau {{AUTH_TOKEN}}'
                        : apiAuthType === 'basic'
                          ? 'user:password'
                          : 'API Key value'
                    }
                    value={apiAuthValue}
                    onChange={(e) => setApiAuthValue(e.target.value)}
                  />
                )}
                <button className="btn" onClick={() => setShowScriptGuide(!showScriptGuide)}>
                  Script Guide (tc.*)
                </button>
              </div>
              {showScriptGuide && (
                <pre className="code mb-3 overflow-x-auto p-3 leading-relaxed">{`// Testaccino tc.* API Scripting Cheat Sheet
const token = tc.getVar('AUTH_TOKEN');
tc.setVar('USER_ID', res.json.data.id);
tc.test('Status 200', () => expect(res.status).toBe(200));`}</pre>
              )}
              {apiMethod !== 'GET' && (
                <textarea
                  rows={4}
                  className="mb-2.5 w-full font-mono !text-[12px]"
                  placeholder='{"key": "value"}'
                  value={apiBody}
                  onChange={(e) => setApiBody(e.target.value)}
                />
              )}
              {apiResult && (
                <div className="result-item" style={{ marginBottom: 14 }}>
                  <div className="result-head">
                    <strong>
                      HTTP {apiResult.status} {apiResult.statusText}
                    </strong>
                    <span className="muted">{apiResult.durationMs}ms</span>
                  </div>
                  {apiResult.error && <div className="error-text">{apiResult.error}</div>}
                  <pre className="code" style={{ maxHeight: 200, overflow: 'auto' }}>
                    {apiResult.rawBody.slice(0, 4000)}
                  </pre>
                  <div className="form-row" style={{ marginTop: 10 }}>
                    <input
                      placeholder="JSONPath (mis. data.token)"
                      value={extractPath}
                      onChange={(e) => setExtractPath(e.target.value)}
                    />
                    <input
                      placeholder="Simpan ke Env Key (mis. AUTH_TOKEN)"
                      value={extractEnvKey}
                      onChange={(e) => setExtractEnvKey(e.target.value)}
                    />
                    <button className="btn primary" onClick={handleExtractJsonVar}>
                      Extract → Env
                    </button>
                  </div>
                  {extractMsg && <div className="muted">{extractMsg}</div>}
                </div>
              )}
            </div>
          )}

          {tab === 'export' && activeProject && (() => {
            const isId = lang === 'id';
            const tip = (textId: string, textEn: string) => ({
              text: isId ? textId : textEn
            });
            const ExportTip = ({
              text,
              scope,
              children
            }: {
              text: string;
              scope?: string;
              children: React.ReactNode;
            }) => (
              <span className="group/tip relative inline-flex">
                {children}
                <span
                  className="pointer-events-none invisible absolute top-[calc(100%+8px)] left-1/2 z-40 w-[230px] -translate-x-1/2 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-2.5 text-left text-[11.5px] leading-relaxed font-normal text-[var(--text-secondary)] opacity-0 transition-opacity duration-150 group-hover/tip:visible group-hover/tip:opacity-100"
                  style={{ boxShadow: 'var(--shadow-popover)' }}
                >
                  {scope && (
                    <span className="mb-1 inline-block rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      {scope}
                    </span>
                  )}
                  <span className="block">{text}</span>
                </span>
              </span>
            );

            return (
              <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4">
                <div className="card !p-5">
                  <div className="mb-3">
                    <h3 className="!m-0">Export &amp; Bundle</h3>
                    <p className="mt-0.5 mb-0 text-[12px] text-[var(--text-muted)]">
                      {isId
                        ? 'Arahkan kursor ke tiap tombol untuk melihat penjelasan format dan cakupannya.'
                        : 'Hover over any button to see format details and export scope.'}
                    </p>
                  </div>
                  <div className="form-row flex-wrap !mb-0">
                    {activeTestCase && (
                      <ExportTip
                        scope={isId ? '1 Test Case Aktif' : 'Active Test Case'}
                        text={
                          tip(
                            'Ekspor skenario bahasa manusia (Given/When/Then) format Gherkin untuk Cucumber atau Playwright-BDD.',
                            'Exports human-readable Gherkin steps (Given/When/Then) for Cucumber or Playwright-BDD.'
                          ).text
                        }
                      >
                        <a
                          className="btn"
                          href={`/api/projects/${activeProject.id}/export-bdd/${activeTestCase.id}`}
                        >
                          Download .feature (BDD)
                        </a>
                      </ExportTip>
                    )}
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Unduh seluruh Test Case project ini sebagai file CSV standar (bisa dibuka di Excel / Sheets).',
                          'Downloads all test cases in this project as a standard CSV file.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-csv${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        Download Excel CSV
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Unduh file Excel asli (.xlsx) berisi seluruh Test Case project ini lengkap dengan sheet panduan. Bisa juga jadi acuan format untuk Import .xlsx.',
                          'Downloads a native Excel (.xlsx) workbook with all project test cases plus a Guide sheet. Also works as a reference for Import .xlsx.'
                        ).text
                      }
                    >
                      <a className="btn primary" href={`/api/projects/${activeProject.id}/export-xlsx${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        Download .xlsx (Binary)
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Impor daftar Test Case baru dari file Excel (.xlsx) langsung ke project ini.',
                          'Imports test cases from an Excel (.xlsx) file directly into this project.'
                        ).text
                      }
                    >
                      <label className="btn cursor-pointer">
                        <Upload size={13} /> Import .xlsx
                        <input
                          type="file"
                          accept=".xlsx"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleImportXlsx(f);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Ekspor format CSV khusus kolom aplikasi TestRail untuk impor lewat menu CSV Import.',
                          'Exports CSV formatted for TestRail CSV Import.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-format/testrail-csv${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        TestRail CSV
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Ekspor format XML khusus TestRail dengan struktur section & step lebih lengkap.',
                          'Exports XML formatted for TestRail with richer section and step structure.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-format/testrail-xml${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        TestRail XML
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Tab-Separated Values — aman untuk copy-paste cepat ke Google Sheets/Notion tanpa terpecah koma.',
                          'Tab-Separated Values — ideal for quick copy-paste into Sheets or Notion without comma conflicts.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-format/tsv${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        TSV
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Tabel matriks Test Case format Markdown (.md) — cocok ditempel ke README GitHub, PR, Wiki, atau Notion.',
                          'Test case matrix in Markdown (.md) — ready to paste into GitHub README, PRs, wikis, or Notion.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-format/markdown${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        Markdown QA Matrix
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Membuka laporan hasil eksekusi test interaktif di tab baru (bisa langsung di-print/save sebagai PDF).',
                          'Opens an interactive execution report in a new tab (printable as PDF).'
                        ).text
                      }
                    >
                      <a
                        className="btn"
                        href={`/api/projects/${activeProject.id}/export-report-html${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open HTML / PDF Report
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Men-generate file kode Playwright (*.spec.ts) ke folder lokal agar bisa dijalankan lewat terminal/CI.',
                          'Generates runnable Playwright (*.spec.ts) project files locally for CLI or CI execution.'
                        ).text
                      }
                    >
                      <button
                        className="btn"
                        onClick={() => {
                          void fetch(`/api/projects/${activeProject.id}/export-playwright`, {
                            method: 'POST',
                            headers: authHeaders
                          })
                            .then((r) => r.json())
                            .then((d: { success?: boolean; targetDir?: string; files?: unknown[] }) => {
                              setExportMsg(
                                d.success
                                  ? `Playwright project diekspor (${d.files?.length || 0} file) ke: ${d.targetDir}`
                                  : 'Gagal export Playwright project'
                              );
                            });
                        }}
                      >
                        Export Playwright Project
                      </button>
                    </ExportTip>
                  </div>
                  {exportMsg && (
                    <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[12px] text-[var(--text-secondary)]">
                      {exportMsg}
                    </div>
                  )}
                </div>

                <div className="card !p-5">
                  <div className="mb-3">
                    <div className="flex items-center gap-2">
                      <h3 className="!m-0">Export CI/CD YAML</h3>
                      <span className="pill-warn !py-0.5 !text-[10.5px]">Next MVP</span>
                    </div>
                    <p className="mt-0.5 mb-0 text-[12px] text-[var(--text-muted)]">
                      {isId
                        ? 'Template konfigurasi pipeline siap pakai untuk menjalankan test otomatis di server CI/CD.'
                        : 'Ready-to-use CI/CD pipeline templates to run tests automatically.'}
                    </p>
                  </div>
                  <div className="form-row flex-wrap !mb-0">
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Unduh template workflow YAML untuk menjalankan test otomatis di GitHub Actions.',
                          'Downloads a GitHub Actions workflow YAML template.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-ci/github${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        GitHub Actions
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Unduh template .gitlab-ci.yml untuk pipeline GitLab CI.',
                          'Downloads a .gitlab-ci.yml pipeline template.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-ci/gitlab${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        GitLab CI
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Unduh template Jenkinsfile untuk dijalankan di server Jenkins.',
                          'Downloads a Jenkinsfile pipeline template.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-ci/jenkins${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        Jenkinsfile
                      </a>
                    </ExportTip>
                    <ExportTip
                      scope={isId ? '1 Project Aktif' : 'Active Project'}
                      text={
                        tip(
                          'Unduh template bitbucket-pipelines.yml untuk Bitbucket Pipelines.',
                          'Downloads a bitbucket-pipelines.yml template.'
                        ).text
                      }
                    >
                      <a className="btn" href={`/api/projects/${activeProject.id}/export-ci/bitbucket${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}>
                        Bitbucket Pipelines
                      </a>
                    </ExportTip>
                  </div>
                </div>
              </div>
            );
          })()}

          {tab === 'tutorial' && (
            <div className="panel">
              <h3>Panduan Cepat AIO Testing App (Windows & macOS)</h3>
              <button
                className="btn primary"
                style={{ marginBottom: 12 }}
                onClick={() => setShowTour(true)}
              >
                Mulai 6-Step Interactive Tour
              </button>
              <ol style={{ lineHeight: 1.8 }}>
                <li>
                  <strong>Install driver browser (sekali per mesin):</strong> jalankan{' '}
                  <code>npx playwright install chromium</code> di terminal.
                </li>
                <li>
                  <strong>Buat Project & Test Case:</strong> tambahkan Base URL dan variabel lingkungan seperti{' '}
                  <code>{'{{BASE_URL}}'}</code> di tab <em>Settings & Env</em>.
                </li>
                <li>
                  <strong>Record atau tambah step manual:</strong> klik tombol <strong>Record</strong> untuk
                  membuka browser Playwright headful, atau muat Chrome Extension dari folder{' '}
                  <code>packages/extension</code> (terhubung otomatis ke <code>ws://127.0.0.1:8765</code>).
                </li>
                <li>
                  <strong>Jalankan & lihat laporan:</strong> klik <strong>Run</strong>, pantau hasil di tab{' '}
                  <em>Results & History</em>, lalu buka laporan cetak/PDF via{' '}
                  <strong>Open HTML / PDF Report</strong> di tab <em>API & Export</em>.
                </li>
              </ol>
            </div>
          )}

          {tab === 'settings' && activeProject && (
            <div className="panel">
              <h3>Project Settings & Environment Variables</h3>
              <div className="grid-2">
                <label>
                  Base URL
                  <input
                    value={activeProject.baseUrl}
                    onChange={(e) => void updateProject({ ...activeProject, baseUrl: e.target.value })}
                  />
                </label>
                <label>
                  Screenshot Mode
                  <select
                    value={activeProject.settings.screenshotMode || 'failure_only'}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: {
                          ...activeProject.settings,
                          screenshotMode: e.target.value as 'none' | 'failure_only' | 'all_steps'
                        }
                      })
                    }
                  >
                    <option value="none">None</option>
                    <option value="failure_only">Failure Only</option>
                    <option value="all_steps">All Steps</option>
                  </select>
                </label>
                <label>
                  Retry Count (0–3)
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={activeProject.settings.retryCount ?? 1}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, retryCount: Number(e.target.value) }
                      })
                    }
                  />
                </label>
                <label>
                  SlowMo (ms)
                  <input
                    type="number"
                    min={0}
                    value={activeProject.settings.slowMoMs ?? 150}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, slowMoMs: Number(e.target.value) }
                      })
                    }
                  />
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(activeProject.settings.headless)}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, headless: e.target.checked }
                      })
                    }
                  />
                  Headless Mode
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(activeProject.settings.recordVideo)}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, recordVideo: e.target.checked }
                      })
                    }
                  />
                  Record Video
                </label>
                <label>
                  Device Emulation (F-15)
                  <select
                    value={activeProject.settings.deviceProfileId || 'desktop_1280'}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, deviceProfileId: e.target.value }
                      })
                    }
                  >
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(activeProject.settings.saveAuthSession)}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, saveAuthSession: e.target.checked }
                      })
                    }
                  />
                  Simpan Auth Session (storageState)
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(activeProject.settings.useAuthSession)}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, useAuthSession: e.target.checked }
                      })
                    }
                  />
                  Gunakan Auth Session tersimpan
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(activeProject.settings.grantGeolocation)}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, grantGeolocation: e.target.checked }
                      })
                    }
                  />
                  Auto-Allow Geolocation (default: -6.2088, 106.8456)
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={Boolean(activeProject.settings.ignoreHTTPSErrors)}
                    onChange={(e) =>
                      void updateProject({
                        ...activeProject,
                        settings: { ...activeProject.settings, ignoreHTTPSErrors: e.target.checked }
                      })
                    }
                  />
                  Ignore HTTPS Errors (staging only)
                </label>
              </div>

              {authInfo && (
                <div className="form-row" style={{ alignItems: 'center', marginBottom: 14 }}>
                  <span className="muted">
                    Auth Session: {authInfo.exists ? `Tersimpan (${authInfo.cookieCount} cookies, ${authInfo.originCount} origins)` : 'Belum ada'} · Extension WS: {extClients} connected
                  </span>
                  {authInfo.exists && (
                    <button
                      className="btn danger"
                      onClick={() => {
                        void fetch(`/api/auth/${activeProject.id}`, {
                          method: 'DELETE',
                          headers: authHeaders
                        }).then(() => setAuthInfo({ exists: false, cookieCount: 0, originCount: 0 }));
                      }}
                    >
                      Hapus Session
                    </button>
                  )}
                  <button
                    className="btn primary"
                    title="Buka browser manual untuk menyelesaikan CAPTCHA/2FA/SSO lalu simpan auth_session.json"
                    onClick={() => {
                      void fetch(`/api/auth/${activeProject.id}/manual-login`, {
                        method: 'POST',
                        headers: authHeaders
                      }).then(() => {
                        void fetch(`/api/auth/${activeProject.id}/info`, { headers: authHeaders })
                          .then((r) => r.json())
                          .then((d: { exists?: boolean; cookieCount?: number; originCount?: number }) =>
                            setAuthInfo({
                              exists: Boolean(d.exists),
                              cookieCount: d.cookieCount || 0,
                              originCount: d.originCount || 0
                            })
                          );
                      });
                    }}
                  >
                    1-Time Manual Login
                  </button>
                </div>
              )}
              <div className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2.5 text-[12px]">
                <div className="mb-1.5 font-semibold text-[var(--text-secondary)]">
                  Master Auth Roles (SQLite) & Multi-Role Sessions
                </div>
                <p className="muted mb-2 text-[11px]">
                  Daftar role disimpan di database <code>aio-testing-app</code> (juga otomatis ter-merge saat import Excel sheet <code>Auth Roles</code> atau kolom <code>AuthRole</code>).
                </p>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <input
                    className="!h-7 w-[140px] rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 text-[12px]"
                    placeholder="Key (mis. admin)"
                    value={newRoleKey}
                    onChange={(e) => setNewRoleKey(e.target.value)}
                  />
                  <input
                    className="!h-7 w-[160px] rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 text-[12px]"
                    placeholder="Label (mis. Admin ERP)"
                    value={newRoleLabel}
                    onChange={(e) => setNewRoleLabel(e.target.value)}
                  />
                  <input
                    className="!h-7 min-w-[180px] flex-1 rounded border border-[var(--border)] bg-[var(--bg-card)] px-2 text-[12px]"
                    placeholder="Deskripsi (opsional)"
                    value={newRoleDesc}
                    onChange={(e) => setNewRoleDesc(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn primary !h-7 !px-2.5 !text-[11.5px]"
                    onClick={() => {
                      const k = newRoleKey.trim();
                      if (!k) return;
                      void fetch(`/api/auth/${activeProject.id}/roles`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', ...authHeaders },
                        body: JSON.stringify({ key: k, label: newRoleLabel, description: newRoleDesc })
                      })
                        .then((r) => r.json())
                        .then((d: { success?: boolean; error?: string; definedRoles?: Array<{ key: string; label?: string; description?: string }> }) => {
                          if (!d.success) {
                            showToast(d.error || 'Gagal menambah role');
                            return;
                          }
                          setDefinedAuthRoles(d.definedRoles || []);
                          setNewRoleKey('');
                          setNewRoleLabel('');
                          setNewRoleDesc('');
                          showToast('Auth Role ditambahkan');
                        });
                    }}
                  >
                    Tambah Role
                  </button>
                </div>
                {(() => {
                  const allKeys = Array.from(
                    new Set([
                      ...definedAuthRoles.map((r) => r.key),
                      ...authRoles.filter((r) => r.role !== 'default').map((r) => r.role)
                    ])
                  );
                  if (allKeys.length === 0) {
                    return <div className="muted text-[11.5px]">Belum ada role terdaftar.</div>;
                  }
                  return (
                    <div className="flex flex-col gap-1.5">
                      {allKeys.map((k) => {
                        const def = definedAuthRoles.find((r) => r.key === k);
                        const sess = authRoles.find((r) => r.role === k);
                        const isEditing = editingRoleKey === k;
                        return (
                          <div
                            key={k}
                            className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[11.5px]"
                          >
                            {isEditing ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <input
                                  className="!h-6 w-[110px] rounded border border-[var(--border)] px-1.5 text-[11.5px]"
                                  value={editRoleKey}
                                  onChange={(e) => setEditRoleKey(e.target.value)}
                                />
                                <input
                                  className="!h-6 w-[140px] rounded border border-[var(--border)] px-1.5 text-[11.5px]"
                                  placeholder="Label"
                                  value={editRoleLabel}
                                  onChange={(e) => setEditRoleLabel(e.target.value)}
                                />
                                <input
                                  className="!h-6 w-[180px] rounded border border-[var(--border)] px-1.5 text-[11.5px]"
                                  placeholder="Deskripsi"
                                  value={editRoleDesc}
                                  onChange={(e) => setEditRoleDesc(e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="btn primary !h-6 !px-2 !text-[11px]"
                                  onClick={() => {
                                    void fetch(`/api/auth/${activeProject.id}/roles/${encodeURIComponent(k)}`, {
                                      method: 'PUT',
                                      headers: { 'Content-Type': 'application/json', ...authHeaders },
                                      body: JSON.stringify({
                                        key: editRoleKey,
                                        label: editRoleLabel,
                                        description: editRoleDesc
                                      })
                                    })
                                      .then((r) => r.json())
                                      .then((d: { success?: boolean; error?: string; definedRoles?: Array<{ key: string; label?: string; description?: string }> }) => {
                                        if (!d.success) {
                                          showToast(d.error || 'Gagal mengubah role');
                                          return;
                                        }
                                        setDefinedAuthRoles(d.definedRoles || []);
                                        setEditingRoleKey(null);
                                        showToast('Auth Role diperbarui');
                                      });
                                  }}
                                >
                                  Simpan
                                </button>
                                <button
                                  type="button"
                                  className="btn !h-6 !px-2 !text-[11px]"
                                  onClick={() => setEditingRoleKey(null)}
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold">{k}</span>
                                {def?.label && def.label !== k && <span>({def.label})</span>}
                                {def?.description && <span className="muted">— {def.description}</span>}
                                <span className="pill-info !py-0 !text-[10px]">
                                  {sess ? `${sess.cookieCount} cookies` : 'Belum ada sesi'}
                                </span>
                              </div>
                            )}
                            {!isEditing && (
                              <div className="flex items-center gap-2">
                                {def && (
                                  <button
                                    type="button"
                                    className="text-[var(--primary)] hover:underline"
                                    onClick={() => {
                                      setEditingRoleKey(k);
                                      setEditRoleKey(def.key);
                                      setEditRoleLabel(def.label || '');
                                      setEditRoleDesc(def.description || '');
                                    }}
                                  >
                                    Edit
                                  </button>
                                )}
                                {sess && (
                                  <button
                                    type="button"
                                    className="text-amber-600 hover:underline"
                                    onClick={() => {
                                      void fetch(`/api/auth/${activeProject.id}?role=${encodeURIComponent(k)}`, {
                                        method: 'DELETE',
                                        headers: authHeaders
                                      }).then(() =>
                                        setAuthRoles((prev) => prev.filter((item) => item.role !== k))
                                      );
                                    }}
                                  >
                                    Hapus Sesi
                                  </button>
                                )}
                                {def && (
                                  <button
                                    type="button"
                                    className="text-red-600 hover:underline"
                                    onClick={() => {
                                      void fetch(`/api/auth/${activeProject.id}/roles/${encodeURIComponent(k)}?deleteSession=true`, {
                                        method: 'DELETE',
                                        headers: authHeaders
                                      })
                                        .then((r) => r.json())
                                        .then((d: { definedRoles?: Array<{ key: string; label?: string; description?: string }> }) => {
                                          setDefinedAuthRoles(d.definedRoles || []);
                                          setAuthRoles((prev) => prev.filter((item) => item.role !== k));
                                          showToast('Auth Role dihapus');
                                        });
                                    }}
                                  >
                                    Hapus Role
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>

              <h4>Nested Folders & 16-Icon Picker</h4>
              <div className="form-row">
                <select
                  style={{ width: 64 }}
                  value={newFolderIcon}
                  onChange={(e) => setNewFolderIcon(e.target.value)}
                >
                  {FOLDER_ICONS.map((ic) => (
                    <option key={ic} value={ic}>
                      {ic}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Path folder (mis. Auth/Login/Negative)"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                />
                <button
                  className="btn primary"
                  onClick={() => {
                    if (!newFolderName.trim()) return;
                    const pathKey = newFolderName.trim();
                    const curFolders = (activeProject as unknown as { folders?: string[] }).folders || [];
                    const curIcons =
                      (activeProject as unknown as { folderIcons?: Record<string, string> }).folderIcons || {};
                    void updateProject({
                      ...activeProject,
                      ...( {
                        folders: Array.from(new Set([...curFolders, pathKey])),
                        folderIcons: { ...curIcons, [pathKey]: newFolderIcon }
                      } as object )
                    });
                    setNewFolderName('');
                  }}
                >
                  Tambah
                </button>
              </div>
              <ul className="list env-list" style={{ marginBottom: 14 }}>
                {(((activeProject as unknown as { folders?: string[] }).folders) || []).map((f) => {
                  const icons =
                    (activeProject as unknown as { folderIcons?: Record<string, string> }).folderIcons || {};
                  return (
                    <li key={f}>
                      <span>
                        {icons[f] || '📁'} {f}
                      </span>
                      <button
                        className="icon-btn"
                        onClick={() => {
                          const curFolders =
                            (activeProject as unknown as { folders?: string[] }).folders || [];
                          void updateProject({
                            ...activeProject,
                            ...({ folders: curFolders.filter((x) => x !== f) } as object)
                          });
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  );
                })}
              </ul>

              <h4>Environment Variables ({'{{VAR}}'})</h4>
              <div className="form-row">
                <input
                  placeholder="KEY (mis. BASE_URL)"
                  value={envKey}
                  onChange={(e) => setEnvKey(e.target.value)}
                />
                <input
                  placeholder="VALUE"
                  value={envVal}
                  onChange={(e) => setEnvVal(e.target.value)}
                />
                <button className="btn primary" onClick={handleAddEnv}>
                  Simpan
                </button>
              </div>
              <ul className="list env-list">
                {Object.entries(activeProject.environment || {}).map(([k, v]) => (
                  <li key={k}>
                    <span>
                      <code>{`{{${k}}}`}</code> = {v}
                    </span>
                    <button
                      className="icon-btn"
                      onClick={() => {
                        const copy = { ...activeProject.environment };
                        delete copy[k];
                        void updateProject({ ...activeProject, environment: copy });
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>
      {showTemplateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowTemplateModal(false)}
        >
          <div
            className="w-full max-w-[440px] rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 text-[15px] font-semibold text-[var(--text-primary)]">
              Download Template Excel (.xlsx)
            </div>
            <p className="muted mb-4 text-[12px]">
              Pilih template yang ingin diunduh:
            </p>
            <div className="grid grid-cols-2 gap-3">
              <a
                href={`/api/templates/test-case.xlsx${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}
                download="template-test-case.xlsx"
                onClick={() => setShowTemplateModal(false)}
                className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-4 text-center text-[12.5px] font-semibold text-[var(--text-primary)] no-underline transition-colors hover:border-[var(--primary)] hover:bg-[var(--bg-card)]"
              >
                <FileSpreadsheet size={20} className="text-[var(--success)]" />
                <span>Template Test Case</span>
                <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                  template-test-case.xlsx
                </span>
              </a>
              <a
                href={`/api/templates/auth-roles.xlsx${authToken ? `?token=${encodeURIComponent(authToken)}` : ''}`}
                download="template-auth-roles.xlsx"
                onClick={() => setShowTemplateModal(false)}
                className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-4 text-center text-[12.5px] font-semibold text-[var(--text-primary)] no-underline transition-colors hover:border-[var(--primary)] hover:bg-[var(--bg-card)]"
              >
                <FileSpreadsheet size={20} className="text-[var(--primary)]" />
                <span>Template Auth Role</span>
                <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                  template-auth-roles.xlsx
                </span>
              </a>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="btn !h-8 !px-3 !text-[12px]"
                onClick={() => setShowTemplateModal(false)}
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
