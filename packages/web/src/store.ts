import { create } from 'zustand';
import type {
  BrowserType,
  DbStats,
  Project,
  RunSummary,
  StepResult,
  TestCase,
  TestStep
} from './types';

interface WorkspaceState {
  projects: Project[];
  activeProjectId: string | null;
  activeSuiteId: string | null;
  activeTestCaseId: string | null;
  dbStats: DbStats | null;
  loading: boolean;
  saving: boolean;
  running: boolean;
  paused: boolean;
  liveResults: StepResult[];
  lastSummary: RunSummary | null;
  error: string | null;

  loadWorkspace: () => Promise<void>;
  saveWorkspace: (projects: Project[]) => Promise<void>;
  setActiveProject: (id: string) => void;
  setActiveSuite: (suiteId: string | null) => void;
  setActiveTestCase: (id: string) => void;
  createProject: (name: string, baseUrl: string) => Promise<void>;
  renameProject: (projectId: string, name: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  updateProject: (project: Project) => Promise<void>;
  createTestCase: (name: string, code: string, suiteId?: string | null) => Promise<void>;
  renameTestCase: (testCaseId: string, name: string) => Promise<void>;
  updateTestCaseMeta: (testCaseId: string, patch: Record<string, unknown>) => Promise<void>;
  deleteTestCase: (id: string) => Promise<void>;
  deleteTestCases: (ids: string[]) => Promise<void>;
  createSuite: (name: string, description?: string, assignTestCaseIds?: string[]) => Promise<void>;
  renameSuite: (suiteId: string, name: string) => Promise<void>;
  deleteSuite: (suiteId: string) => Promise<void>;
  assignTestCaseSuite: (testCaseId: string, suiteId: string | null) => Promise<void>;
  assignTestCasesSuite: (testCaseIds: string[], suiteId: string | null) => Promise<void>;
  updateSteps: (testCaseId: string, steps: TestStep[]) => Promise<void>;
  runActiveTestCase: (browserType?: BrowserType) => Promise<void>;
  pauseRun: () => Promise<void>;
  resumeRun: () => Promise<void>;
  stopRun: () => Promise<void>;
  applyLiveProgress: (result: StepResult) => void;
}

function getAuthHeaders(): Record<string, string> {
  try {
    const token = localStorage.getItem('aio_auth_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

const ACTIVE_PROJ_KEY = 'aio_active_project_id';
const ACTIVE_SUITE_KEY = 'aio_active_suite_id';
const ACTIVE_TC_KEY = 'aio_active_tc_id';

function readStoredId(key: string): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

function saveActiveSelection(
  projectId: string | null,
  suiteId: string | null,
  testCaseId: string | null
): void {
  try {
    if (projectId) localStorage.setItem(ACTIVE_PROJ_KEY, projectId);
    else localStorage.removeItem(ACTIVE_PROJ_KEY);
    if (suiteId) localStorage.setItem(ACTIVE_SUITE_KEY, suiteId);
    else localStorage.removeItem(ACTIVE_SUITE_KEY);
    if (testCaseId) localStorage.setItem(ACTIVE_TC_KEY, testCaseId);
    else localStorage.removeItem(ACTIVE_TC_KEY);
  } catch {
    // ignore storage errors
  }
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  projects: [],
  activeProjectId: null,
  activeSuiteId: null,
  activeTestCaseId: null,
  dbStats: null,
  loading: false,
  saving: false,
  running: false,
  paused: false,
  liveResults: [],
  lastSummary: null,
  error: null,

  loadWorkspace: async () => {
    set({ loading: true, error: null });
    try {
      const headers = getAuthHeaders();
      const [wsRes, statsRes] = await Promise.all([
        fetch('/api/workspace', { headers }),
        fetch('/api/db/stats', { headers })
      ]);
      const ws = (await wsRes.json()) as { projects?: Project[] };
      const statsData = (await statsRes.json()) as { stats?: DbStats };
      const projects = ws.projects || [];
      const firstProj = projects[0] || null;
      const wantedProjId = get().activeProjectId || readStoredId(ACTIVE_PROJ_KEY);
      const curProj = projects.find((p) => p.id === wantedProjId) || firstProj;
      const curProjId = curProj?.id || null;

      const suiteIds = new Set((curProj?.suites || []).map((s) => s.id));
      const wantedTcId = get().activeTestCaseId || readStoredId(ACTIVE_TC_KEY);
      const curTc = curProj?.testCases?.find((tc) => tc.id === wantedTcId) || null;
      const wantedSuiteId = get().activeSuiteId || readStoredId(ACTIVE_SUITE_KEY);
      const validWantedSuite =
        wantedSuiteId && (wantedSuiteId === '__ungrouped__' || suiteIds.has(wantedSuiteId))
          ? wantedSuiteId
          : null;
      const curSuiteId =
        validWantedSuite ||
        (curTc ? (curTc.suiteId && suiteIds.has(curTc.suiteId) ? curTc.suiteId : '__ungrouped__') : null) ||
        curProj?.suites?.[0]?.id ||
        (curProj && curProj.testCases.length > 0 ? '__ungrouped__' : null);

      const matchesSuite = (tc: TestCase) =>
        curSuiteId === '__ungrouped__'
          ? !tc.suiteId || !suiteIds.has(tc.suiteId)
          : tc.suiteId === curSuiteId;
      const resolvedTc =
        curTc && (!curSuiteId || matchesSuite(curTc))
          ? curTc
          : curProj?.testCases?.find(matchesSuite) || curProj?.testCases?.[0] || null;
      const curTcId = resolvedTc?.id || null;
      saveActiveSelection(curProjId, curSuiteId, curTcId);
      set({
        projects,
        activeProjectId: curProjId,
        activeSuiteId: curSuiteId,
        activeTestCaseId: curTcId,
        dbStats: statsData.stats || null,
        loading: false
      });
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : 'Gagal memuat workspace dari server'
      });
    }
  },

  saveWorkspace: async (projects) => {
    set({ projects, saving: true, error: null });
    try {
      const res = await fetch('/api/workspace', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ projects })
      });
      const data = (await res.json()) as { success: boolean; stats?: DbStats; error?: string };
      if (!data.success) throw new Error(data.error || 'Gagal menyimpan workspace');
      set({ saving: false, dbStats: data.stats || get().dbStats });
    } catch (err) {
      set({
        saving: false,
        error: err instanceof Error ? err.message : 'Gagal menyimpan workspace'
      });
    }
  },

  setActiveProject: (id) => {
    const proj = get().projects.find((p) => p.id === id);
    const firstSuiteId =
      proj?.suites?.[0]?.id ||
      (proj && proj.testCases.length > 0 ? '__ungrouped__' : null);
    const firstTc = proj?.testCases?.find((tc) =>
      firstSuiteId === '__ungrouped__' ? !tc.suiteId : tc.suiteId === firstSuiteId
    ) || proj?.testCases?.[0] || null;
    saveActiveSelection(id, firstSuiteId, firstTc?.id || null);
    set({
      activeProjectId: id,
      activeSuiteId: firstSuiteId,
      activeTestCaseId: firstTc?.id || null,
      liveResults: [],
      lastSummary: null
    });
  },

  setActiveSuite: (suiteId) => {
    const proj = get().projects.find((p) => p.id === get().activeProjectId);
    if (!proj) {
      set({ activeSuiteId: suiteId, activeTestCaseId: null, liveResults: [], lastSummary: null });
      return;
    }
    const suiteIds = new Set((proj.suites || []).map((s) => s.id));
    const matchesSuite = (tc: TestCase) =>
      suiteId === '__ungrouped__'
        ? !tc.suiteId || !suiteIds.has(tc.suiteId)
        : tc.suiteId === suiteId;
    const curTc = proj.testCases.find((tc) => tc.id === get().activeTestCaseId);
    const nextTc = curTc && matchesSuite(curTc) ? curTc : proj.testCases.find(matchesSuite) || null;
    saveActiveSelection(get().activeProjectId, suiteId, nextTc?.id || null);
    set({
      activeSuiteId: suiteId,
      activeTestCaseId: nextTc?.id || null,
      liveResults: [],
      lastSummary: null
    });
  },

  setActiveTestCase: (id) => {
    const proj = get().projects.find((p) => p.id === get().activeProjectId);
    const tc = proj?.testCases?.find((t) => t.id === id);
    const suiteIds = new Set((proj?.suites || []).map((s) => s.id));
    const nextSuiteId = tc
      ? tc.suiteId && suiteIds.has(tc.suiteId)
        ? tc.suiteId
        : '__ungrouped__'
      : get().activeSuiteId;
    saveActiveSelection(get().activeProjectId, nextSuiteId, id);
    set({ activeTestCaseId: id, activeSuiteId: nextSuiteId, liveResults: [], lastSummary: null });
  },

  createProject: async (name, baseUrl) => {
    const now = Date.now();
    const id = `proj_${Math.random().toString(36).slice(2, 10)}`;
    const project: Project = {
      id,
      name: name.trim(),
      version: '1.0.0',
      baseUrl: baseUrl.trim() || 'https://example.com',
      projectType: 'web',
      environment: { BASE_URL: baseUrl.trim() || 'https://example.com' },
      settings: {
        headless: false,
        slowMoMs: 150,
        defaultTimeoutMs: 15000,
        fallbackTimeoutMs: 5000,
        retryCount: 1,
        screenshotMode: 'failure_only',
        recordVideo: false,
        ignoreHTTPSErrors: false,
        browserType: 'chromium'
      },
      suites: [],
      testCases: [],
      runHistory: [],
      createdAt: now,
      updatedAt: now
    };
    const next = [project, ...get().projects];
    await get().saveWorkspace(next);
    set({ activeProjectId: id, activeTestCaseId: null });
  },

  renameProject: async (projectId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projectId ? { ...p, name: trimmed, updatedAt: now } : p
    );
    await get().saveWorkspace(next);
  },

  deleteProject: async (id) => {
    const next = get().projects.filter((p) => p.id !== id);
    await get().saveWorkspace(next);
    const first = next[0] || null;
    set({
      activeProjectId: first?.id || null,
      activeTestCaseId: first?.testCases?.[0]?.id || null
    });
  },

  updateProject: async (updated) => {
    const next = get().projects.map((p) =>
      p.id === updated.id ? { ...updated, updatedAt: Date.now() } : p
    );
    await get().saveWorkspace(next);
  },

  createTestCase: async (name, code, suiteId = null) => {
    const projId = get().activeProjectId;
    if (!projId) return;
    const now = Date.now();
    const tcId = `tc_${Math.random().toString(36).slice(2, 10)}`;
    const proj = get().projects.find((p) => p.id === projId);
    if (!proj) return;

    const tc: TestCase = {
      id: tcId,
      projectId: projId,
      suiteId: suiteId ?? null,
      module: 'Core',
      scenarioCode: code.trim() || `TS-${String(proj.testCases.length + 1).padStart(3, '0')}`,
      name: name.trim(),
      testType: 'positive',
      priority: 'high',
      baseUrl: proj.baseUrl,
      platform: 'web',
      lastRunStatus: 'untested',
      steps: [
        {
          id: `st_${Math.random().toString(36).slice(2, 10)}`,
          testCaseId: tcId,
          stepOrder: 1,
          type: 'navigate',
          url: '{{BASE_URL}}',
          description: 'Buka halaman awal'
        }
      ],
      elements: [],
      createdAt: now,
      updatedAt: now
    };
    const next = get().projects.map((p) =>
      p.id === projId ? { ...p, testCases: [...p.testCases, tc], updatedAt: now } : p
    );
    await get().saveWorkspace(next);
    set({ activeTestCaseId: tcId, activeSuiteId: suiteId ?? '__ungrouped__' });
  },

  renameTestCase: async (testCaseId, name) => {
    const projId = get().activeProjectId;
    const trimmed = name.trim();
    if (!projId || !trimmed) return;
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            testCases: p.testCases.map((tc) =>
              tc.id === testCaseId ? { ...tc, name: trimmed, updatedAt: now } : tc
            ),
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
  },

  updateTestCaseMeta: async (testCaseId, patch) => {
    const projId = get().activeProjectId;
    if (!projId) return;
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            testCases: p.testCases.map((tc) =>
              tc.id === testCaseId
                ? {
                    ...tc,
                    lastRunStatus:
                      patch.outOfScope === false && tc.lastRunStatus === 'out_of_scope'
                        ? 'untested'
                        : tc.lastRunStatus,
                    meta: { ...(tc.meta || {}), ...patch },
                    updatedAt: now
                  }
                : tc
            ),
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
  },

  deleteTestCase: async (id) => {
    const projId = get().activeProjectId;
    if (!projId) return;
    const next = get().projects.map((p) =>
      p.id === projId
        ? { ...p, testCases: p.testCases.filter((tc) => tc.id !== id), updatedAt: Date.now() }
        : p
    );
    await get().saveWorkspace(next);
    const updatedProj = next.find((p) => p.id === projId);
    set({ activeTestCaseId: updatedProj?.testCases?.[0]?.id || null });
  },

  deleteTestCases: async (ids) => {
    const projId = get().activeProjectId;
    if (!projId || ids.length === 0) return;
    const idSet = new Set(ids);
    const next = get().projects.map((p) =>
      p.id === projId
        ? { ...p, testCases: p.testCases.filter((tc) => !idSet.has(tc.id)), updatedAt: Date.now() }
        : p
    );
    await get().saveWorkspace(next);
    const updatedProj = next.find((p) => p.id === projId);
    const curActive = get().activeTestCaseId;
    set({
      activeTestCaseId:
        curActive && !idSet.has(curActive) ? curActive : updatedProj?.testCases?.[0]?.id || null
    });
  },

  createSuite: async (name, description, assignTestCaseIds) => {
    const projId = get().activeProjectId;
    const trimmed = name.trim();
    if (!projId || !trimmed) return;
    const now = Date.now();
    const suiteId = `suite_${Math.random().toString(36).slice(2, 10)}`;
    const suite = {
      id: suiteId,
      projectId: projId,
      name: trimmed,
      description: description?.trim() || undefined,
      createdAt: now,
      updatedAt: now
    };
    const idSet = assignTestCaseIds && assignTestCaseIds.length > 0 ? new Set(assignTestCaseIds) : null;
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            suites: [...(p.suites || []), suite],
            testCases: idSet
              ? p.testCases.map((tc) =>
                  idSet.has(tc.id) ? { ...tc, suiteId, updatedAt: now } : tc
                )
              : p.testCases,
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
    set({
      activeSuiteId: suiteId,
      activeTestCaseId: assignTestCaseIds && assignTestCaseIds.length > 0 ? assignTestCaseIds[0] : null,
      liveResults: [],
      lastSummary: null
    });
  },

  renameSuite: async (suiteId, name) => {
    const projId = get().activeProjectId;
    const trimmed = name.trim();
    if (!projId || !trimmed) return;
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            suites: (p.suites || []).map((s) =>
              s.id === suiteId ? { ...s, name: trimmed, updatedAt: now } : s
            ),
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
  },

  deleteSuite: async (suiteId) => {
    const projId = get().activeProjectId;
    if (!projId) return;
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            suites: (p.suites || []).filter((s) => s.id !== suiteId),
            testCases: p.testCases.map((tc) =>
              tc.suiteId === suiteId ? { ...tc, suiteId: null, updatedAt: now } : tc
            ),
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
    if (get().activeSuiteId === suiteId) {
      set({ activeSuiteId: '__ungrouped__' });
    }
  },

  assignTestCaseSuite: async (testCaseId, suiteId) => {
    const projId = get().activeProjectId;
    if (!projId) return;
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            testCases: p.testCases.map((tc) =>
              tc.id === testCaseId ? { ...tc, suiteId, updatedAt: now } : tc
            ),
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
  },

  assignTestCasesSuite: async (testCaseIds, suiteId) => {
    const projId = get().activeProjectId;
    if (!projId || testCaseIds.length === 0) return;
    const idSet = new Set(testCaseIds);
    const now = Date.now();
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            testCases: p.testCases.map((tc) =>
              idSet.has(tc.id) ? { ...tc, suiteId, updatedAt: now } : tc
            ),
            updatedAt: now
          }
        : p
    );
    await get().saveWorkspace(next);
  },

  updateSteps: async (testCaseId, steps) => {
    const projId = get().activeProjectId;
    if (!projId) return;
    const normalized = steps.map((s, idx) => ({ ...s, stepOrder: idx + 1 }));
    const next = get().projects.map((p) =>
      p.id === projId
        ? {
            ...p,
            testCases: p.testCases.map((tc) =>
              tc.id === testCaseId ? { ...tc, steps: normalized, updatedAt: Date.now() } : tc
            ),
            updatedAt: Date.now()
          }
        : p
    );
    await get().saveWorkspace(next);
  },

  runActiveTestCase: async (browserType) => {
    const { activeProjectId, activeTestCaseId } = get();
    if (!activeProjectId || !activeTestCaseId) return;
    set({ running: true, paused: false, liveResults: [], lastSummary: null, error: null });
    try {
      const res = await fetch('/api/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          projectId: activeProjectId,
          testCaseId: activeTestCaseId,
          browserType
        })
      });
      const data = (await res.json()) as { success: boolean; summary?: RunSummary; error?: string };
      if (!data.success || !data.summary) {
        throw new Error(data.error || 'Eksekusi gagal');
      }
      set({ running: false, paused: false, lastSummary: data.summary });
      await get().loadWorkspace();
    } catch (err) {
      set({
        running: false,
        paused: false,
        error: err instanceof Error ? err.message : 'Gagal menjalankan test'
      });
    }
  },

  pauseRun: async () => {
    await fetch('/api/runner/pause', { method: 'POST', headers: getAuthHeaders() });
    set({ paused: true });
  },

  resumeRun: async () => {
    await fetch('/api/runner/resume', { method: 'POST', headers: getAuthHeaders() });
    set({ paused: false });
  },

  stopRun: async () => {
    await fetch('/api/runner/stop', { method: 'POST', headers: getAuthHeaders() });
    set({ running: false, paused: false });
  },

  applyLiveProgress: (result) => {
    set((state) => ({
      liveResults: [...state.liveResults.filter((r) => r.stepId !== result.stepId), result]
    }));
  }
}));
