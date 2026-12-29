import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  AIO_BUNDLE_EXTENSION,
  AIO_BUNDLE_MIME,
  RUNNER_DEVICE_PROFILES,
  createProjectBundle,
  deriveExploratoryScenarioStatus,
  expandScenarioSteps,
  generateGherkinFromScenario,
  parseProjectBundle,
  type ApiSpec,
  type BrowserType,
  type GlobalSettings,
  type Project,
  type RunSummary,
  type TestCase
} from '@aio-testing/shared';
import { SQLiteWorkspaceStorage } from './sqliteStorage';
import { pausePlayback, resumePlayback, runPlayback, stopPlayback } from './runner/playwrightRunner';
import { executeApiRequest } from './runner/apiRunner';
import { generatePlaywrightProjectFiles } from './exporters/playwrightExporter';
import { generateProjectHtmlReport } from './exporters/htmlReportGenerator';
import { ChromeRecorder } from './runner/chromeRecorder';
import { ExtensionWSServer } from './wsRecorderServer';
import {
  AUTH_ENABLED,
  hashPassword,
  requireAuth,
  requireRole,
  signJwt,
  verifyPassword,
  type UserRole
} from './authService';
import { exportAuthRolesTemplateXlsx, exportProjectToXlsx, importAuthRolesFromXlsx, importTestCasesFromXlsx } from './exporters/xlsxService';
import {
  exportCiConfig,
  exportMarkdownMatrix,
  exportTestRailCsv,
  exportTestRailXml,
  exportTsv,
  type CiProvider
} from './exporters/multiFormatExporter';
import {
  SuiteScheduler,
  sendScheduleNotification,
  verifyWebhookSecret,
  type SuiteSchedule
} from './schedulerService';
import { generateScenarioVariations } from './scenarioGenerator';
import { chromium } from 'playwright';

const PORT = Number(process.env.PORT || 4170);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), '../../data');
const WORKSPACE_DIR = process.env.WORKSPACE_DIR || undefined;

const storage = new SQLiteWorkspaceStorage(DATA_DIR, WORKSPACE_DIR);
const chromeRecorder = new ChromeRecorder();

// Seed default admin account if no users exist yet
if (storage.listUsers().length === 0) {
  const adminUser = process.env.AUTH_ADMIN_USER || 'admin';
  const adminPass = process.env.AUTH_ADMIN_PASSWORD || 'admin123';
  storage.upsertUser({
    id: `usr_${crypto.randomUUID().slice(0, 8)}`,
    username: adminUser,
    passwordHash: hashPassword(adminPass),
    role: 'admin',
    createdAt: Date.now()
  });
}
const extWsPort = Number(process.env.EXT_WS_PORT || 8765);
const extWsServer = new ExtensionWSServer(extWsPort, {
  onDomEvent: (step) => {
    broadcast('recorder:new-step', step);
  },
  onStatusChange: (isRecording) => {
    broadcast('recorder:status-changed', { isRecording });
  },
  onClientCountChange: (count) => {
    broadcast('recorder:clients-changed', { count });
  }
});

function normalizeAuthRole(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function getAuthSessionsDir(project: Project): string {
  const dirs = storage.getProjectFolder(project.name, project.id);
  return path.join(dirs.projectDir, 'auth_sessions');
}

function getAuthSessionPath(project: Project, role?: string): string {
  const dirs = storage.getProjectFolder(project.name, project.id);
  const safeRole = normalizeAuthRole(role);
  if (!safeRole || safeRole === 'default') {
    return path.join(dirs.projectDir, 'auth_session.json');
  }
  return path.join(getAuthSessionsDir(project), `${safeRole}.json`);
}

function resolveRunAuth(project: Project, tc: TestCase, baseSettings: Project['settings']) {
  const rawRole = normalizeAuthRole(tc.meta?.authRole);
  if (rawRole === 'none' || rawRole === 'guest' || rawRole === 'anonymous') {
    return {
      authSessionPath: undefined,
      settings: { ...baseSettings, useAuthSession: false, saveAuthSession: false }
    };
  }
  const authSessionPath = getAuthSessionPath(project, rawRole || undefined);
  const saveRoleSession = tc.meta?.saveAuthSession === true;
  if (rawRole) {
    return {
      authSessionPath,
      settings: {
        ...baseSettings,
        useAuthSession: fs.existsSync(authSessionPath) ? true : baseSettings.useAuthSession,
        saveAuthSession: saveRoleSession ? true : baseSettings.saveAuthSession
      }
    };
  }
  return { authSessionPath, settings: baseSettings };
}

const app = express();
app.use(express.json({ limit: '10mb' }));

// CORS restricted to localhost / dev origins
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:') ||
      origin === `http://${HOST}:${PORT}`)
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Webhook-Secret');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const wsClients = new Set<WebSocket>();

wss.on('connection', (socket, req) => {
  const origin = req.headers.origin || '';
  if (
    origin &&
    !origin.startsWith('http://localhost:') &&
    !origin.startsWith('http://127.0.0.1:') &&
    !origin.startsWith('chrome-extension://')
  ) {
    socket.close(1008, 'Origin not allowed');
    return;
  }
  wsClients.add(socket);
  socket.on('close', () => wsClients.delete(socket));
});

function broadcast(event: string, payload: unknown): void {
  const msg = JSON.stringify({ event, payload });
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function getWorkspace(): { projects: Project[]; settings: GlobalSettings } {
  return storage.loadWorkspace();
}

// Health & DB stats
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'aio-testing-server',
    version: '0.2.0',
    mode: 'web-local',
    authEnabled: AUTH_ENABLED
  });
});

// Multi-User Auth & Role Access endpoints
app.get('/api/auth/status', (_req, res) => {
  res.json({ success: true, authEnabled: AUTH_ENABLED });
});

app.post('/api/auth/login', (req, res) => {
  const { username, password } = req.body as { username?: string; password?: string };
  if (!username || !password) {
    res.status(400).json({ success: false, error: 'username and password are required' });
    return;
  }
  const user = storage.findUserByUsername(username.trim());
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ success: false, error: 'Invalid credentials' });
    return;
  }
  const token = signJwt({ id: user.id, username: user.username, role: user.role });
  res.json({
    success: true,
    token,
    user: { id: user.id, username: user.username, role: user.role, createdAt: user.createdAt }
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ success: true, authEnabled: AUTH_ENABLED, user: req.user });
});

app.get('/api/users', requireAuth, requireRole('admin'), (_req, res) => {
  res.json({ success: true, users: storage.listUsers() });
});

app.post('/api/users', requireAuth, requireRole('admin'), (req, res) => {
  const { username, password, role } = req.body as {
    username?: string;
    password?: string;
    role?: UserRole;
  };
  if (!username?.trim() || !password || password.length < 6) {
    res.status(400).json({ success: false, error: 'username and password (min 6 chars) are required' });
    return;
  }
  if (storage.findUserByUsername(username.trim())) {
    res.status(409).json({ success: false, error: 'Username already exists' });
    return;
  }
  const validRole: UserRole = role === 'admin' || role === 'viewer' ? role : 'qa';
  const record = {
    id: `usr_${crypto.randomUUID().slice(0, 8)}`,
    username: username.trim(),
    passwordHash: hashPassword(password),
    role: validRole,
    createdAt: Date.now()
  };
  storage.upsertUser(record);
  res.status(201).json({
    success: true,
    user: { id: record.id, username: record.username, role: record.role, createdAt: record.createdAt }
  });
});

app.delete('/api/users/:id', requireAuth, requireRole('admin'), (req, res) => {
  const userId = String(req.params.id);
  if (req.user?.id === userId) {
    res.status(400).json({ success: false, error: 'Cannot delete the currently signed-in user' });
    return;
  }
  storage.deleteUser(userId);
  res.json({ success: true });
});

// Require auth on remaining /api routes (except public auth, health, and CI webhook)
app.use('/api', (req, res, next) => {
  if (
    req.path === '/health' ||
    req.path === '/auth/status' ||
    req.path === '/auth/login' ||
    req.path === '/webhooks/ci/trigger'
  ) {
    next();
    return;
  }
  requireAuth(req, res, next);
});

app.get('/api/db/stats', (_req, res) => {
  res.json({ success: true, stats: storage.getStats() });
});

// Full workspace read/write
app.get('/api/workspace', (_req, res) => {
  res.json({ success: true, ...getWorkspace() });
});

app.put('/api/workspace', requireRole('admin', 'qa'), (req, res) => {
  const body = req.body as { projects?: Project[]; settings?: GlobalSettings };
  if (!Array.isArray(body?.projects)) {
    res.status(400).json({ success: false, error: 'projects must be an array' });
    return;
  }
  storage.saveWorkspace(body.projects, body.settings);
  res.json({ success: true, stats: storage.getStats() });
});

// Project CRUD convenience endpoints
app.post('/api/projects', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const input = req.body as Partial<Project>;
  if (!input.name?.trim()) {
    res.status(400).json({ success: false, error: 'Project name is required' });
    return;
  }
  const now = Date.now();
  const project: Project = {
    id: input.id || `proj_${crypto.randomUUID().slice(0, 8)}`,
    name: input.name.trim(),
    version: input.version || '1.0.0',
    description: input.description || '',
    baseUrl: input.baseUrl?.trim() || 'https://example.com',
    projectType: input.projectType || 'web',
    environment: input.environment || {},
    settings: input.settings || {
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
    suites: input.suites || [],
    testCases: input.testCases || [],
    runHistory: [],
    createdAt: now,
    updatedAt: now
  };
  projects.unshift(project);
  storage.saveWorkspace(projects, settings);
  res.status(201).json({ success: true, project });
});

app.delete('/api/projects/:id', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const next = projects.filter((p) => p.id !== req.params.id);
  storage.saveWorkspace(next, settings);
  res.json({ success: true });
});

// Element Repository CRUD & Duplicate Selector Detection
app.get('/api/projects/:id/elements', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const elements: Array<{
    id: string;
    testCaseId: string;
    scenarioCode: string;
    testCaseName: string;
    name: string;
    tagName?: string;
    selectors?: Record<string, string | undefined>;
    primarySelector: string;
    duplicateCount: number;
  }> = [];

  const selectorUsage = new Map<string, Array<{ testCaseId: string; scenarioCode: string; elementName: string }>>();
  const recordSelector = (sel: string | undefined, tcId: string, scenarioCode: string, elementName: string) => {
    const norm = (sel || '').trim();
    if (!norm) return;
    const list = selectorUsage.get(norm) || [];
    list.push({ testCaseId: tcId, scenarioCode, elementName });
    selectorUsage.set(norm, list);
  };

  for (const tc of project.testCases || []) {
    for (const el of tc.elements || []) {
      const primarySelector =
        el.selectors?.primary || el.selectors?.aria || el.selectors?.css || el.selectors?.xpath || '';
      recordSelector(primarySelector, tc.id, tc.scenarioCode, el.name);
      elements.push({
        id: el.id,
        testCaseId: tc.id,
        scenarioCode: tc.scenarioCode,
        testCaseName: tc.name,
        name: el.name,
        tagName: el.tagName,
        selectors: el.selectors as Record<string, string | undefined>,
        primarySelector,
        duplicateCount: 1
      });
    }
    // Also index step selectors so duplicates across test steps are caught
    for (const st of tc.steps || []) {
      if (st.selector && st.type !== 'navigate') {
        recordSelector(st.selector, tc.id, tc.scenarioCode, `Step #${st.stepOrder} (${st.type})`);
      }
    }
  }

  for (const el of elements) {
    if (el.primarySelector) {
      el.duplicateCount = selectorUsage.get(el.primarySelector)?.length || 1;
    }
  }

  const duplicates = Array.from(selectorUsage.entries())
    .filter(([, usages]) => usages.length > 1)
    .map(([selector, usages]) => ({ selector, count: usages.length, usages }))
    .sort((a, b) => b.count - a.count);

  res.json({ success: true, elements, duplicates });
});

app.post('/api/projects/:id/elements', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  const { testCaseId, name, tagName, selectors } = req.body as {
    testCaseId?: string;
    name?: string;
    tagName?: string;
    selectors?: { primary?: string; aria?: string; css?: string; xpath?: string };
  };
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const tc = project.testCases.find((t) => t.id === testCaseId) || project.testCases[0];
  if (!tc) {
    res.status(400).json({ success: false, error: 'Project must have at least one test case' });
    return;
  }
  if (!name?.trim()) {
    res.status(400).json({ success: false, error: 'Element name is required' });
    return;
  }
  const element = {
    id: `el_${crypto.randomUUID().slice(0, 8)}`,
    testCaseId: tc.id,
    name: name.trim(),
    tagName: tagName?.trim() || undefined,
    selectors: selectors || {}
  };
  tc.elements = [...(tc.elements || []), element];
  tc.updatedAt = Date.now();
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.status(201).json({ success: true, element });
});

app.put('/api/projects/:id/elements/:elId', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const patch = req.body as {
    name?: string;
    tagName?: string;
    selectors?: { primary?: string; aria?: string; css?: string; xpath?: string };
  };
  let updated = null;
  for (const tc of project.testCases || []) {
    const idx = (tc.elements || []).findIndex((e) => e.id === req.params.elId);
    if (idx >= 0) {
      tc.elements[idx] = {
        ...tc.elements[idx],
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.tagName !== undefined ? { tagName: patch.tagName.trim() } : {}),
        ...(patch.selectors !== undefined ? { selectors: patch.selectors } : {})
      };
      updated = tc.elements[idx];
      tc.updatedAt = Date.now();
      break;
    }
  }
  if (!updated) {
    res.status(404).json({ success: false, error: 'Element not found' });
    return;
  }
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.json({ success: true, element: updated });
});

app.delete('/api/projects/:id/elements/:elId', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  let removed = false;
  for (const tc of project.testCases || []) {
    const before = (tc.elements || []).length;
    tc.elements = (tc.elements || []).filter((e) => e.id !== req.params.elId);
    if (tc.elements.length !== before) {
      removed = true;
      tc.updatedAt = Date.now();
    }
  }
  if (!removed) {
    res.status(404).json({ success: false, error: 'Element not found' });
    return;
  }
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.json({ success: true });
});

// Binary .xlsx Export & Import (exceljs)
app.get('/api/templates/test-case.xlsx', async (_req, res) => {
  const emptyTemplateProject: Project = {
    id: 'template',
    name: 'Template Test Case',
    version: '1.0.0',
    baseUrl: 'https://example.com',
    projectType: 'web',
    environment: {},
    settings: {},
    suites: [],
    testCases: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  const buffer = await exportProjectToXlsx(emptyTemplateProject);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="template-test-case.xlsx"');
  res.send(buffer);
});

app.get('/api/templates/auth-roles.xlsx', async (_req, res) => {
  const buffer = await exportAuthRolesTemplateXlsx();
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', 'attachment; filename="template-auth-roles.xlsx"');
  res.send(buffer);
});

app.get('/api/projects/:id/export-xlsx', async (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const buffer = await exportProjectToXlsx(project);
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-testcases.xlsx"`);
  res.send(buffer);
});

app.post('/api/projects/:id/import-xlsx', requireRole('admin', 'qa'), async (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const { base64, suiteId } = req.body as { base64?: string; suiteId?: string | null };
  if (!base64 || typeof base64 !== 'string') {
    res.status(400).json({ success: false, error: 'base64 Excel file payload is required' });
    return;
  }
  try {
    const buffer = Buffer.from(base64, 'base64');
    const validSuiteId =
      suiteId && (project.suites || []).some((s) => s.id === suiteId) ? suiteId : null;
    const imported = (await importTestCasesFromXlsx(buffer, project.id, project.baseUrl)).map(
      (tc) => (validSuiteId ? { ...tc, suiteId: validSuiteId } : tc)
    );
    const sheetRoles = await importAuthRolesFromXlsx(buffer);
    const existingRoles = Array.isArray(project.settings.authRoles) ? [...project.settings.authRoles] : [];
    const roleMap = new Map(existingRoles.map((r) => [r.key, r]));
    let rolesAdded = 0;
    for (const r of sheetRoles) {
      if (!roleMap.has(r.key)) {
        roleMap.set(r.key, r);
        rolesAdded++;
      } else {
        const cur = roleMap.get(r.key)!;
        roleMap.set(r.key, {
          key: r.key,
          label: r.label || cur.label,
          description: r.description || cur.description
        });
      }
    }
    for (const tc of imported) {
      const k = normalizeAuthRole(tc.meta?.authRole);
      if (k && k !== 'default' && k !== 'none' && k !== 'guest' && k !== 'anonymous' && !roleMap.has(k)) {
        roleMap.set(k, { key: k, label: k });
        rolesAdded++;
      }
    }
    project.settings = { ...project.settings, authRoles: Array.from(roleMap.values()) };
    project.testCases = [...(project.testCases || []), ...imported];
    project.updatedAt = Date.now();
    storage.saveWorkspace(projects, settings);
    res.status(201).json({
      success: true,
      importedCount: imported.length,
      importedRolesCount: rolesAdded,
      authRoles: project.settings.authRoles,
      testCases: imported
    });
  } catch (err) {
    res.status(400).json({
      success: false,
      error: err instanceof Error ? err.message : 'Failed to parse .xlsx file'
    });
  }
});

const VIEWPORT_PRESETS: Record<
  string,
  { label: string; width: number; height: number; isMobile: boolean; hasTouch: boolean }
> = {
  desktop: { label: 'Desktop', width: 1280, height: 720, isMobile: false, hasTouch: false },
  tablet: { label: 'Tablet', width: 768, height: 1024, isMobile: true, hasTouch: true },
  mobile: { label: 'Mobile', width: 375, height: 812, isMobile: true, hasTouch: true }
};

function resolveSelectedViewports(tc: TestCase) {
  const raw = Array.isArray(tc.meta?.viewports) ? (tc.meta?.viewports as unknown[]) : [];
  const valid = raw
    .map((v) => String(v || '').toLowerCase())
    .filter((k) => Boolean(VIEWPORT_PRESETS[k]));
  const unique = Array.from(new Set(valid));
  return unique.length > 0 ? unique.map((k) => VIEWPORT_PRESETS[k]) : [null];
}

async function runPlaybackWithViewports(
  expandedSteps: ReturnType<typeof expandScenarioSteps>,
  tc: TestCase,
  baseOpts: Parameters<typeof runPlayback>[1]
): Promise<RunSummary> {
  const viewports = resolveSelectedViewports(tc);
  if (viewports.length === 1) {
    return runPlayback(expandedSteps, {
      ...baseOpts,
      viewportOverride: viewports[0]
    });
  }

  const startedAt = Date.now();
  const combinedResults: RunSummary['stepResults'] = [];
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let lastVideo: string | null = null;
  let anyFailed = false;
  let anyStopped = false;

  for (const vp of viewports) {
    const vpRunId = `${baseOpts.runId}_${vp ? vp.label.toLowerCase() : 'def'}`;
    const vpSummary = await runPlayback(expandedSteps, {
      ...baseOpts,
      runId: vpRunId,
      viewportOverride: vp
    });
    if (vpSummary.videoFile) lastVideo = vpSummary.videoFile;
    if (vpSummary.status === 'failed') anyFailed = true;
    if (vpSummary.status === 'stopped') anyStopped = true;
    totalPassed += vpSummary.passedCount;
    totalFailed += vpSummary.failedCount;
    totalSkipped += vpSummary.skippedCount;
    const prefix = vp ? `[${vp.label} ${vp.width}×${vp.height}] ` : '';
    for (const sr of vpSummary.stepResults || []) {
      combinedResults.push({
        ...sr,
        stepId: `${sr.stepId}_${vp ? vp.label.toLowerCase() : 'def'}`,
        usedSelector: sr.usedSelector ? `${prefix}${sr.usedSelector}` : prefix.trim() || undefined
      });
    }
    if (anyStopped) break;
  }

  const finishedAt = Date.now();
  return {
    runId: baseOpts.runId,
    projectId: baseOpts.projectId,
    testCaseId: baseOpts.testCaseId,
    scenarioCode: baseOpts.scenarioCode,
    scenarioName: baseOpts.scenarioName,
    browserType: baseOpts.browserType || 'chromium',
    status: anyStopped ? 'stopped' : anyFailed ? 'failed' : 'passed',
    startedAt,
    finishedAt,
    durationMs: finishedAt - startedAt,
    passedCount: totalPassed,
    failedCount: totalFailed,
    skippedCount: totalSkipped,
    videoFile: lastVideo,
    stepResults: combinedResults
  };
}

let isBatchStopped = false;

// Helper to execute a batch of test cases for Scheduler, Batch Runner & CI Webhook
async function executeSuiteBatch(
  projectId: string,
  testCaseIds: string[],
  concurrency = 1,
  headlessOverride?: boolean
): Promise<{ status: 'passed' | 'failed' | 'stopped'; summaries: RunSummary[] }> {
  isBatchStopped = false;
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === projectId);
  if (!project) return { status: 'failed', summaries: [] };

  const targetIds =
    testCaseIds.length > 0 ? testCaseIds : (project.testCases || []).map((t) => t.id);
  const dirs = storage.getProjectFolder(project.name, project.id);
  const uploadsDir = path.join(dirs.projectDir, '_uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const summaries: RunSummary[] = [];
  let overall: 'passed' | 'failed' | 'stopped' = 'passed';

  const workerCount = Math.max(1, Math.min(4, Math.floor(concurrency || 1)));
  const totalCount = targetIds.length;
  let completedCount = 0;
  let passedCount = 0;
  let failedCount = 0;
  broadcast('batch:progress', {
    projectId,
    completed: 0,
    total: totalCount,
    passed: 0,
    failed: 0,
    currentCode: '',
    currentName: 'Memulai batch...'
  });

  const effectiveHeadless =
    headlessOverride !== undefined ? headlessOverride : Boolean(project.settings.headless);

  const queue = [...targetIds];
  const runNext = async (): Promise<void> => {
    while (queue.length > 0 && !isBatchStopped) {
      const tcId = queue.shift();
      if (!tcId) break;
      const tc = project.testCases.find((t) => t.id === tcId);
      if (!tc) continue;
      if (tc.lastRunStatus === 'out_of_scope' || tc.meta?.outOfScope === true) {
        const nowTs = Date.now();
        const oosSummary: RunSummary = {
          runId: `run_${nowTs}_${crypto.randomBytes(2).toString('hex')}`,
          projectId: project.id,
          testCaseId: tc.id,
          scenarioCode: tc.scenarioCode,
          scenarioName: tc.name,
          browserType: project.settings.browserType || settings.defaultBrowser || 'chromium',
          status: 'out_of_scope',
          startedAt: nowTs,
          finishedAt: nowTs,
          durationMs: 0,
          passedCount: 0,
          failedCount: 0,
          skippedCount: tc.steps?.length || 0,
          stepResults: []
        };
        tc.lastRunStatus = 'out_of_scope';
        tc.updatedAt = nowTs;
        project.runHistory = [oosSummary, ...(project.runHistory || [])].slice(0, 50);
        summaries.push(oosSummary);
        completedCount++;
        broadcast('batch:progress', {
          projectId,
          completed: completedCount,
          total: totalCount,
          passed: passedCount,
          failed: failedCount,
          currentCode: tc.scenarioCode,
          currentName: tc.name
        });
        continue;
      }
      broadcast('batch:progress', {
        projectId,
        completed: completedCount,
        total: totalCount,
        passed: passedCount,
        failed: failedCount,
        currentCode: tc.scenarioCode,
        currentName: tc.name
      });
      const expandedSteps = expandScenarioSteps(tc.steps || [], project.testCases, tc.id, 8);
      const runId = `run_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
      const authCfg = resolveRunAuth(project, tc, { ...project.settings, headless: effectiveHeadless });
      const summary = await runPlaybackWithViewports(expandedSteps, tc, {
        runId,
        projectId: project.id,
        testCaseId: tc.id,
        scenarioCode: tc.scenarioCode,
        scenarioName: tc.name,
        baseUrl: tc.baseUrl || project.baseUrl,
        browserType: project.settings.browserType || settings.defaultBrowser || 'chromium',
        settings: authCfg.settings,
        env: project.environment,
        screenshotsDir: dirs.screenshotsDir,
        videosDir: dirs.videosDir,
        uploadsDir,
        authSessionPath: authCfg.authSessionPath,
        geoOverride:
          tc.meta?.geolocation === 'allow' || tc.meta?.geolocation === 'deny'
            ? tc.meta.geolocation
            : null,
        onProgress: (ev) => broadcast('runner:step-progress', ev)
      });
      tc.lastRunStatus = deriveExploratoryScenarioStatus(tc.steps) || summary.status;
      tc.updatedAt = Date.now();
      project.runHistory = [summary, ...(project.runHistory || [])].slice(0, 50);
      summaries.push(summary);
      completedCount++;
      if (summary.status === 'passed') passedCount++;
      else if (summary.status !== 'out_of_scope') {
        failedCount++;
        overall = summary.status;
      }
      broadcast('batch:progress', {
        projectId,
        completed: completedCount,
        total: totalCount,
        passed: passedCount,
        failed: failedCount,
        currentCode: tc.scenarioCode,
        currentName: tc.name,
        lastStatus: summary.status,
        lastDurationMs: summary.durationMs
      });
    }
  };
  await Promise.all(Array.from({ length: workerCount }, () => runNext()));
  if (isBatchStopped) overall = 'stopped';

  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  broadcast('scheduler:batch-finished', { projectId, status: overall, count: summaries.length });
  return { status: overall, summaries };
}

// Data-Driven Loop Runner (runs 1 test case across multiple CSV/JSON dataset rows)
app.post('/api/run-dataset', requireRole('admin', 'qa'), async (req, res) => {
  const { projectId, testCaseId, rows } = req.body as {
    projectId?: string;
    testCaseId?: string;
    rows?: Array<Record<string, string>>;
  };
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === projectId);
  const tc = project?.testCases.find((t) => t.id === testCaseId);
  if (!project || !tc) {
    res.status(404).json({ success: false, error: 'Project or test case not found' });
    return;
  }
  const dataset = Array.isArray(rows) && rows.length > 0 ? rows : [{}];
  const dirs = storage.getProjectFolder(project.name, project.id);
  const uploadsDir = path.join(dirs.projectDir, '_uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const expandedSteps = expandScenarioSteps(tc.steps || [], project.testCases, tc.id, 8);
  const summaries: RunSummary[] = [];

  for (let i = 0; i < dataset.length; i++) {
    const mergedEnv = { ...(project.environment || {}), ...(dataset[i] || {}) };
    const runId = `run_${Date.now()}_d${i + 1}`;
    const authCfg = resolveRunAuth(project, tc, { ...project.settings, headless: true });
    const summary = await runPlayback(expandedSteps, {
      runId,
      projectId: project.id,
      testCaseId: tc.id,
      scenarioCode: `${tc.scenarioCode}[#${i + 1}]`,
      scenarioName: tc.name,
      baseUrl: tc.baseUrl || project.baseUrl,
      browserType: project.settings.browserType || settings.defaultBrowser || 'chromium',
      settings: authCfg.settings,
      env: mergedEnv,
      screenshotsDir: dirs.screenshotsDir,
      videosDir: dirs.videosDir,
      uploadsDir,
      authSessionPath: authCfg.authSessionPath,
      geoOverride:
        tc.meta?.geolocation === 'allow' || tc.meta?.geolocation === 'deny'
          ? tc.meta.geolocation
          : null,
      onProgress: (ev) => broadcast('runner:step-progress', ev)
    });
    summaries.push(summary);
    project.runHistory = [summary, ...(project.runHistory || [])].slice(0, 50);
  }

  const allPassed = summaries.every((s) => s.status === 'passed');
  tc.lastRunStatus = allPassed ? 'passed' : 'failed';
  tc.updatedAt = Date.now();
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.json({ success: true, totalRows: dataset.length, status: tc.lastRunStatus, summaries });
});

// Parallel Batch Runner endpoint (concurrency 1..4)
app.post('/api/projects/:id/run-batch', requireRole('admin', 'qa'), async (req, res) => {
  const { testCaseIds, concurrency, headless } = req.body as {
    testCaseIds?: string[];
    concurrency?: number;
    headless?: boolean;
  };
  const result = await executeSuiteBatch(
    String(req.params.id),
    Array.isArray(testCaseIds) ? testCaseIds : [],
    Number(concurrency || 1),
    typeof headless === 'boolean' ? headless : undefined
  );
  res.json({ success: true, ...result });
});

app.post('/api/projects/:id/stop-batch', requireRole('admin', 'qa'), async (req, res) => {
  isBatchStopped = true;
  await stopPlayback();
  broadcast('batch:stopped', { projectId: String(req.params.id) });
  res.json({ success: true });
});

const scheduler = new SuiteScheduler(
  () => storage.listSchedules(),
  async (schedule) => {
    const now = Date.now();
    const res = await executeSuiteBatch(schedule.projectId, schedule.testCaseIds);
    storage.upsertSchedule({
      ...schedule,
      lastRunAt: now,
      lastStatus: res.status,
      nextRunAt: now + schedule.intervalMinutes * 60_000
    });
    await sendScheduleNotification(
      schedule.notifyWebhookUrl,
      schedule.name,
      res.status,
      res.summaries.length
    );
  }
);

// Upload file into project _uploads/ for file_upload steps (v1.4.0)
app.post('/api/projects/:id/uploads', requireRole('admin', 'qa'), (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const { filename, base64 } = req.body as { filename?: string; base64?: string };
  const safeName = path.basename(String(filename || '').trim());
  if (!safeName || !base64) {
    res.status(400).json({ success: false, error: 'filename and base64 are required' });
    return;
  }
  const dirs = storage.getProjectFolder(project.name, project.id);
  const uploadsDir = path.join(dirs.projectDir, '_uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const target = path.resolve(uploadsDir, safeName);
  if (!target.startsWith(uploadsDir + path.sep)) {
    res.status(400).json({ success: false, error: 'Unsafe filename' });
    return;
  }
  fs.writeFileSync(target, Buffer.from(base64, 'base64'));
  res.status(201).json({ success: true, filename: safeName });
});

// Element-Driven Multi-Scenario Generator (v1.4.0)
app.post('/api/projects/:id/generate-scenarios', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  const { testCaseId } = req.body as { testCaseId?: string };
  const source = project?.testCases.find((t) => t.id === testCaseId);
  if (!project || !source) {
    res.status(404).json({ success: false, error: 'Project or test case not found' });
    return;
  }
  const variants = generateScenarioVariations(source);
  project.testCases = [...project.testCases, ...variants];
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.status(201).json({ success: true, count: variants.length, testCases: variants });
});

// 1-Time Manual Login & Auth Session Save (CAPTCHA / 2FA / SSO — v1.4.0)
app.post('/api/auth/:projectId/manual-login', requireRole('admin', 'qa'), async (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const targetUrl = project.baseUrl || 'https://example.com';
  const sessionPath = getAuthSessionPath(project);
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    // Save storageState periodically and right before user closes the page
    const saveTimer = setInterval(() => {
      void context.storageState({ path: sessionPath }).catch(() => {});
    }, 3000);
    await new Promise<void>((resolve) => {
      page.on('close', () => resolve());
      browser?.on('disconnected', () => resolve());
    });
    clearInterval(saveTimer);
    res.json({ success: true, message: 'Auth session saved', sessionPath });
  } catch (err) {
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  } finally {
    if (browser && browser.isConnected()) {
      await browser.close().catch(() => {});
    }
  }
});

// Test Suite Scheduler endpoints
app.get('/api/projects/:id/schedules', (req, res) => {
  res.json({ success: true, schedules: storage.listSchedules(req.params.id) });
});

app.post('/api/projects/:id/schedules', requireRole('admin', 'qa'), (req, res) => {
  const { name, testCaseIds, intervalMinutes, enabled } = req.body as {
    name?: string;
    testCaseIds?: string[];
    intervalMinutes?: number;
    enabled?: boolean;
  };
  if (!name?.trim()) {
    res.status(400).json({ success: false, error: 'Schedule name is required' });
    return;
  }
  const interval = Math.max(1, Number(intervalMinutes || 60));
  const now = Date.now();
  const schedule: SuiteSchedule = {
    id: `sch_${crypto.randomUUID().slice(0, 8)}`,
    projectId: String(req.params.id),
    name: name.trim(),
    testCaseIds: Array.isArray(testCaseIds) ? testCaseIds : [],
    intervalMinutes: interval,
    enabled: enabled !== false,
    lastRunAt: null,
    lastStatus: null,
    nextRunAt: now + interval * 60_000,
    createdAt: now
  };
  storage.upsertSchedule(schedule);
  res.status(201).json({ success: true, schedule });
});

app.put('/api/schedules/:id', requireRole('admin', 'qa'), (req, res) => {
  const existing = storage.listSchedules().find((s) => s.id === req.params.id);
  if (!existing) {
    res.status(404).json({ success: false, error: 'Schedule not found' });
    return;
  }
  const patch = req.body as Partial<SuiteSchedule>;
  const updated: SuiteSchedule = {
    ...existing,
    ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
    ...(patch.testCaseIds !== undefined ? { testCaseIds: patch.testCaseIds } : {}),
    ...(patch.intervalMinutes !== undefined
      ? { intervalMinutes: Math.max(1, Number(patch.intervalMinutes)) }
      : {}),
    ...(patch.enabled !== undefined ? { enabled: Boolean(patch.enabled) } : {})
  };
  storage.upsertSchedule(updated);
  res.json({ success: true, schedule: updated });
});

app.delete('/api/schedules/:id', requireRole('admin', 'qa'), (req, res) => {
  storage.deleteSchedule(String(req.params.id));
  res.json({ success: true });
});

app.post('/api/schedules/:id/run-now', requireRole('admin', 'qa'), async (req, res) => {
  const schedule = storage.listSchedules().find((s) => s.id === req.params.id);
  if (!schedule) {
    res.status(404).json({ success: false, error: 'Schedule not found' });
    return;
  }
  const now = Date.now();
  const result = await executeSuiteBatch(schedule.projectId, schedule.testCaseIds);
  const updated: SuiteSchedule = {
    ...schedule,
    lastRunAt: now,
    lastStatus: result.status,
    nextRunAt: now + schedule.intervalMinutes * 60_000
  };
  storage.upsertSchedule(updated);
  res.json({ success: true, schedule: updated, ...result });
});

// CI Webhook trigger (GitHub Actions / GitLab CI)
app.post('/api/webhooks/ci/trigger', async (req, res) => {
  const providedSecret =
    (typeof req.headers['x-webhook-secret'] === 'string' && req.headers['x-webhook-secret']) ||
    (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : null);
  if (!verifyWebhookSecret(providedSecret)) {
    res.status(401).json({ success: false, error: 'Invalid CI webhook secret' });
    return;
  }
  const { projectId, scheduleId, testCaseIds } = req.body as {
    projectId?: string;
    scheduleId?: string;
    testCaseIds?: string[];
  };
  let targetProjectId = projectId;
  let targetCaseIds = Array.isArray(testCaseIds) ? testCaseIds : [];
  if (scheduleId) {
    const sch = storage.listSchedules().find((s) => s.id === scheduleId);
    if (!sch) {
      res.status(404).json({ success: false, error: 'Schedule not found' });
      return;
    }
    targetProjectId = sch.projectId;
    targetCaseIds = sch.testCaseIds;
  }
  if (!targetProjectId) {
    res.status(400).json({ success: false, error: 'projectId or scheduleId is required' });
    return;
  }
  const result = await executeSuiteBatch(targetProjectId, targetCaseIds);
  res.json({ success: true, projectId: targetProjectId, ...result });
});

// Run Playwright scenario (supports F-05 call_scenario expansion + F-06 exploratory status)
app.post('/api/run', requireRole('admin', 'qa'), async (req, res) => {
  const { projectId, testCaseId, browserType } = req.body as {
    projectId?: string;
    testCaseId?: string;
    browserType?: BrowserType;
  };
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const tc: TestCase | undefined = project.testCases.find((t) => t.id === testCaseId);
  if (!tc) {
    res.status(404).json({ success: false, error: 'Test case not found' });
    return;
  }

  if (tc.lastRunStatus === 'out_of_scope' || tc.meta?.outOfScope === true) {
    const nowTs = Date.now();
    const oosSummary: RunSummary = {
      runId: `run_${nowTs}_${crypto.randomBytes(2).toString('hex')}`,
      projectId: project.id,
      testCaseId: tc.id,
      scenarioCode: tc.scenarioCode,
      scenarioName: tc.name,
      browserType: browserType || project.settings.browserType || settings.defaultBrowser || 'chromium',
      status: 'out_of_scope',
      startedAt: nowTs,
      finishedAt: nowTs,
      durationMs: 0,
      passedCount: 0,
      failedCount: 0,
      skippedCount: tc.steps?.length || 0,
      stepResults: []
    };
    tc.lastRunStatus = 'out_of_scope';
    tc.updatedAt = nowTs;
    project.runHistory = [oosSummary, ...(project.runHistory || [])].slice(0, 50);
    project.updatedAt = nowTs;
    storage.saveWorkspace(projects, settings);
    broadcast('runner:finished', oosSummary);
    res.json({ success: true, summary: oosSummary });
    return;
  }

  const expandedSteps = expandScenarioSteps(tc.steps || [], project.testCases, tc.id, 8);
  const dirs = storage.getProjectFolder(project.name, project.id);
  const uploadsDir = path.join(dirs.projectDir, '_uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const runId = `run_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;

  broadcast('runner:started', { runId, projectId: project.id, testCaseId: tc.id });
  const authCfg = resolveRunAuth(project, tc, project.settings);
  const summary: RunSummary = await runPlaybackWithViewports(expandedSteps, tc, {
    runId,
    projectId: project.id,
    testCaseId: tc.id,
    scenarioCode: tc.scenarioCode,
    scenarioName: tc.name,
    baseUrl: tc.baseUrl || project.baseUrl,
    browserType: browserType || project.settings.browserType || settings.defaultBrowser || 'chromium',
    settings: authCfg.settings,
    env: project.environment,
    screenshotsDir: dirs.screenshotsDir,
    videosDir: dirs.videosDir,
    uploadsDir,
    authSessionPath: authCfg.authSessionPath,
    geoOverride:
      tc.meta?.geolocation === 'allow' || tc.meta?.geolocation === 'deny'
        ? tc.meta.geolocation
        : null,
    onProgress: (ev) => broadcast('runner:step-progress', ev)
  });

  // Update lastRunStatus (respecting exploratory status if set)
  tc.lastRunStatus = deriveExploratoryScenarioStatus(tc.steps) || summary.status;
  tc.updatedAt = Date.now();
  project.runHistory = [summary, ...(project.runHistory || [])].slice(0, 50);
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);

  broadcast('runner:finished', summary);
  res.json({ success: true, summary });
});

app.post('/api/runner/pause', (_req, res) => {
  pausePlayback();
  broadcast('runner:paused', { paused: true });
  res.json({ success: true });
});

app.post('/api/runner/resume', (_req, res) => {
  resumePlayback();
  broadcast('runner:resumed', { paused: false });
  res.json({ success: true });
});

app.post('/api/runner/stop', async (_req, res) => {
  await stopPlayback();
  broadcast('runner:stopped', { stopped: true });
  res.json({ success: true });
});

// Device Emulation profiles (F-15)
app.get('/api/devices', (_req, res) => {
  res.json({ success: true, profiles: RUNNER_DEVICE_PROFILES });
});

// Recorder endpoints (F-07, F-08)
app.get('/api/recorder/status', (_req, res) => {
  res.json({
    success: true,
    isRecording: chromeRecorder.isActive() || extWsServer.isRecording,
    extensionClients: extWsServer.getClientCount(),
    extWsPort: extWsServer.port
  });
});

app.post('/api/recorder/start', async (req, res) => {
  const { projectId, testCaseId, browserType, defaultUrl } = req.body as {
    projectId?: string;
    testCaseId?: string;
    browserType?: BrowserType;
    defaultUrl?: string;
  };
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === projectId);
  try {
    const sessionId = `rec_${Date.now()}`;
    extWsServer.startRecording(sessionId);
    await chromeRecorder.start(browserType || project?.settings.browserType || 'chromium', {
      defaultUrl: defaultUrl || project?.baseUrl || 'https://example.com',
      settings: project?.settings,
      onStep: (step) => {
        if ((step.type as string) === '__stop_recording__') {
          extWsServer.stopRecording();
          void chromeRecorder.stop();
          broadcast('recorder:status-changed', { isRecording: false });
          return;
        }
        // Persist directly to SQLite so recorded steps are never lost even if WS disconnects
        if (projectId && testCaseId) {
          try {
            const ws = getWorkspace();
            const proj = ws.projects.find((p) => p.id === projectId);
            const tc = proj?.testCases.find((t) => t.id === testCaseId);
            if (proj && tc) {
              tc.steps = tc.steps || [];
              tc.steps.push({
                ...step,
                testCaseId: tc.id,
                stepOrder: tc.steps.length + 1
              });
              tc.updatedAt = Date.now();
              proj.updatedAt = Date.now();
              storage.saveWorkspace(ws.projects, ws.settings);
            }
          } catch (persistErr) {
            console.warn('[Recorder] Failed to persist step:', persistErr);
          }
        }
        broadcast('recorder:new-step', { ...step, projectId, testCaseId });
      },
      onDisconnected: () => {
        extWsServer.stopRecording();
        broadcast('recorder:status-changed', { isRecording: false });
      }
    });
    broadcast('recorder:status-changed', { isRecording: true });
    res.json({ success: true, sessionId });
  } catch (err) {
    extWsServer.stopRecording();
    res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/recorder/stop', async (_req, res) => {
  extWsServer.stopRecording();
  await chromeRecorder.stop();
  broadcast('recorder:status-changed', { isRecording: false });
  res.json({ success: true });
});

app.post('/api/recorder/screenshot', async (_req, res) => {
  const shot = await chromeRecorder.captureScreenshot();
  res.status(shot.success ? 200 : 400).json(shot);
});

// Auth Session (storageState) endpoints (F-14, supports multi-role via ?role=)
app.get('/api/auth/:projectId/roles', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const readSummary = (role: string, sessionPath: string) => {
    try {
      const parsed = JSON.parse(fs.readFileSync(sessionPath, 'utf-8')) as {
        cookies?: unknown[];
        origins?: unknown[];
      };
      return {
        role,
        cookieCount: Array.isArray(parsed.cookies) ? parsed.cookies.length : 0,
        originCount: Array.isArray(parsed.origins) ? parsed.origins.length : 0
      };
    } catch {
      return { role, cookieCount: 0, originCount: 0 };
    }
  };
  const roles: Array<{ role: string; cookieCount: number; originCount: number }> = [];
  const defaultPath = getAuthSessionPath(project);
  if (fs.existsSync(defaultPath)) {
    roles.push(readSummary('default', defaultPath));
  }
  const rolesDir = getAuthSessionsDir(project);
  if (fs.existsSync(rolesDir)) {
    for (const file of fs.readdirSync(rolesDir)) {
      if (!file.endsWith('.json')) continue;
      const roleName = file.slice(0, -5);
      roles.push(readSummary(roleName, path.join(rolesDir, file)));
    }
  }
  res.json({
    success: true,
    roles,
    definedRoles: Array.isArray(project.settings.authRoles) ? project.settings.authRoles : []
  });
});

app.post('/api/auth/:projectId/roles', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const body = req.body as { key?: string; label?: string; description?: string };
  const key = normalizeAuthRole(body.key);
  if (!key || key === 'default' || key === 'none' || key === 'guest' || key === 'anonymous') {
    res.status(400).json({ success: false, error: 'Invalid role key (reserved or empty)' });
    return;
  }
  const current = Array.isArray(project.settings.authRoles) ? [...project.settings.authRoles] : [];
  if (current.some((r) => r.key === key)) {
    res.status(409).json({ success: false, error: `Role "${key}" already exists` });
    return;
  }
  const nextRole = {
    key,
    ...(body.label?.trim() ? { label: body.label.trim() } : {}),
    ...(body.description?.trim() ? { description: body.description.trim() } : {})
  };
  project.settings = { ...project.settings, authRoles: [...current, nextRole] };
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.status(201).json({ success: true, role: nextRole, definedRoles: project.settings.authRoles });
});

app.put('/api/auth/:projectId/roles/:key', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const oldKey = normalizeAuthRole(req.params.key);
  const body = req.body as { key?: string; label?: string; description?: string };
  const newKey = body.key !== undefined ? normalizeAuthRole(body.key) : oldKey;
  if (!newKey || newKey === 'default' || newKey === 'none' || newKey === 'guest' || newKey === 'anonymous') {
    res.status(400).json({ success: false, error: 'Invalid role key (reserved or empty)' });
    return;
  }
  const current = Array.isArray(project.settings.authRoles) ? [...project.settings.authRoles] : [];
  const idx = current.findIndex((r) => r.key === oldKey);
  if (idx === -1) {
    res.status(404).json({ success: false, error: `Role "${oldKey}" not found` });
    return;
  }
  if (newKey !== oldKey && current.some((r) => r.key === newKey)) {
    res.status(409).json({ success: false, error: `Role "${newKey}" already exists` });
    return;
  }
  const updated = {
    key: newKey,
    ...(body.label !== undefined
      ? body.label.trim()
        ? { label: body.label.trim() }
        : {}
      : current[idx].label
        ? { label: current[idx].label }
        : {}),
    ...(body.description !== undefined
      ? body.description.trim()
        ? { description: body.description.trim() }
        : {}
      : current[idx].description
        ? { description: current[idx].description }
        : {})
  };
  current[idx] = updated;
  if (newKey !== oldKey) {
    const oldFile = getAuthSessionPath(project, oldKey);
    const newFile = getAuthSessionPath(project, newKey);
    if (fs.existsSync(oldFile) && !fs.existsSync(newFile)) {
      fs.renameSync(oldFile, newFile);
    }
    for (const tc of project.testCases || []) {
      if (normalizeAuthRole(tc.meta?.authRole) === oldKey) {
        tc.meta = { ...(tc.meta || {}), authRole: newKey };
      }
    }
  }
  project.settings = { ...project.settings, authRoles: current };
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.json({ success: true, role: updated, definedRoles: project.settings.authRoles });
});

app.delete('/api/auth/:projectId/roles/:key', requireRole('admin', 'qa'), (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const key = normalizeAuthRole(req.params.key);
  const current = Array.isArray(project.settings.authRoles) ? project.settings.authRoles : [];
  project.settings = {
    ...project.settings,
    authRoles: current.filter((r) => r.key !== key)
  };
  if (req.query.deleteSession === 'true') {
    const sessionPath = getAuthSessionPath(project, key);
    if (fs.existsSync(sessionPath)) fs.unlinkSync(sessionPath);
  }
  project.updatedAt = Date.now();
  storage.saveWorkspace(projects, settings);
  res.json({ success: true, definedRoles: project.settings.authRoles });
});

app.get('/api/auth/:projectId/info', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const role = typeof req.query.role === 'string' ? req.query.role : undefined;
  const sessionPath = getAuthSessionPath(project, role);
  if (!fs.existsSync(sessionPath)) {
    res.json({ success: true, role: normalizeAuthRole(role) || 'default', exists: false, cookieCount: 0, originCount: 0 });
    return;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(sessionPath, 'utf-8')) as {
      cookies?: unknown[];
      origins?: unknown[];
    };
    res.json({
      success: true,
      role: normalizeAuthRole(role) || 'default',
      exists: true,
      cookieCount: Array.isArray(parsed.cookies) ? parsed.cookies.length : 0,
      originCount: Array.isArray(parsed.origins) ? parsed.origins.length : 0
    });
  } catch {
    res.json({ success: true, role: normalizeAuthRole(role) || 'default', exists: false, cookieCount: 0, originCount: 0 });
  }
});

app.delete('/api/auth/:projectId', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const role = typeof req.query.role === 'string' ? req.query.role : undefined;
  const sessionPath = getAuthSessionPath(project, role);
  if (fs.existsSync(sessionPath)) fs.unlinkSync(sessionPath);
  res.json({ success: true, role: normalizeAuthRole(role) || 'default' });
});

// API Testing Runner (F-16)
app.post('/api/api-runner/execute', async (req, res) => {
  const { projectId, spec, timeoutMs } = req.body as {
    projectId?: string;
    spec?: ApiSpec;
    timeoutMs?: number;
  };
  if (!spec || !spec.method || !spec.endpoint) {
    res.status(400).json({ success: false, error: 'method and endpoint are required' });
    return;
  }
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === projectId);
  const result = await executeApiRequest(spec, {
    baseUrl: project?.baseUrl,
    env: project?.environment,
    timeoutMs
  });
  res.json({ success: true, result });
});

// Portable .aio-testing bundle export / import (F-04)
app.get('/api/projects/:id/export-bundle', (req, res) => {
  const { projects, settings } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const bundle = createProjectBundle(project, settings);
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
  res.setHeader('Content-Type', AIO_BUNDLE_MIME);
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.${AIO_BUNDLE_EXTENSION}"`);
  res.send(JSON.stringify(bundle, null, 2));
});

app.post('/api/projects/import-bundle', (req, res) => {
  try {
    const parsed = parseProjectBundle(req.body);
    const { projects, settings } = getWorkspace();
    const now = Date.now();
    const imported: Project = {
      ...parsed.project,
      id: `proj_${crypto.randomUUID().slice(0, 8)}`,
      createdAt: parsed.project.createdAt || now,
      updatedAt: now
    };
    projects.unshift(imported);
    // Security fix (SEC-002): never allow an imported bundle to overwrite global workspaceRootDir
    const safeSettings = parsed.globalSettings
      ? { ...settings, ...parsed.globalSettings, workspaceRootDir: settings.workspaceRootDir }
      : settings;
    storage.saveWorkspace(projects, safeSettings);
    res.status(201).json({ success: true, project: imported });
  } catch (err) {
    res.status(400).json({ success: false, error: err instanceof Error ? err.message : String(err) });
  }
});

// BDD / Gherkin .feature export (F-17)
app.get('/api/projects/:id/export-bdd/:tcId', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  const tc = project?.testCases.find((t) => t.id === req.params.tcId);
  if (!project || !tc) {
    res.status(404).json({ success: false, error: 'Project or test case not found' });
    return;
  }
  const feature = generateGherkinFromScenario(tc, project.baseUrl);
  const safeCode = tc.scenarioCode.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'scenario';
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeCode}.feature"`);
  res.send(feature);
});

// Export Playwright Project files to project folder (with path traversal guard) (F-18)
app.post('/api/projects/:id/export-playwright', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const files = generatePlaywrightProjectFiles(project);
  const dirs = storage.getProjectFolder(project.name, project.id);
  const targetDir = path.resolve(dirs.reportsDir, 'playwright-export');
  fs.mkdirSync(targetDir, { recursive: true });
  for (const f of files) {
    const outPath = path.resolve(targetDir, f.relativePath);
    if (!outPath.startsWith(targetDir + path.sep) && outPath !== targetDir) {
      res.status(400).json({ success: false, error: `Blocked unsafe export path: ${f.relativePath}` });
      return;
    }
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, f.content, 'utf-8');
  }
  res.json({ success: true, targetDir, files });
});

// Spreadsheet (CSV Excel-compatible) export (F-20)
app.get('/api/projects/:id/export-csv', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const csvEsc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [
    ['ScenarioCode', 'Module', 'Name', 'Platform', 'Type', 'Priority', 'LastStatus', 'StepsCount'].join(',')
  ];
  for (const tc of project.testCases || []) {
    rows.push(
      [
        tc.scenarioCode,
        tc.module,
        tc.name,
        tc.platform,
        tc.testType,
        tc.priority,
        tc.lastRunStatus,
        tc.steps?.length || 0
      ]
        .map(csvEsc)
        .join(',')
    );
  }
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-testcases.csv"`);
  res.send('\uFEFF' + rows.join('\r\n'));
});

// Multi-format exports: TestRail CSV/XML, TSV, Markdown QA Matrix
app.get('/api/projects/:id/export-format/:format', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
  const format = String(req.params.format).toLowerCase();
  if (format === 'testrail-csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-testrail.csv"`);
    res.send(exportTestRailCsv(project));
    return;
  }
  if (format === 'testrail-xml') {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-testrail.xml"`);
    res.send(exportTestRailXml(project));
    return;
  }
  if (format === 'tsv') {
    res.setHeader('Content-Type', 'text/tab-separated-values; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-testcases.tsv"`);
    res.send(exportTsv(project));
    return;
  }
  if (format === 'markdown') {
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}-qa-matrix.md"`);
    res.send(exportMarkdownMatrix(project));
    return;
  }
  res.status(400).json({ success: false, error: `Unsupported format: ${format}` });
});

// CI/CD YAML generator (GitHub Actions, GitLab CI, Jenkins, Bitbucket)
app.get('/api/projects/:id/export-ci/:provider', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const rawProvider = String(req.params.provider).toLowerCase();
  const provider: CiProvider =
    rawProvider === 'gitlab' || rawProvider === 'jenkins' || rawProvider === 'bitbucket'
      ? rawProvider
      : 'github';
  const cfg = exportCiConfig(project, provider);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${cfg.filename}"`);
  res.send(cfg.content);
});

// HTML / Print-to-PDF Report export (F-19)
app.get('/api/projects/:id/export-report-html', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const html = generateProjectHtmlReport(project);
  const dirs = storage.getProjectFolder(project.name, project.id);
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'project';
  fs.writeFileSync(path.join(dirs.reportsDir, `${safeName}-report.html`), html, 'utf-8');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// Engine & system status (F-21)
app.get('/api/engine/status', (_req, res) => {
  res.json({
    success: true,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
    extWsPort: extWsServer.port,
    extensionClients: extWsServer.getClientCount(),
    dbStats: storage.getStats(),
    playwrightHint: 'npx playwright install chromium firefox webkit'
  });
});

// Safe artifact serving with path traversal guard
app.get('/api/artifacts/:projectId/:kind/:file', (req, res) => {
  const { projectId, kind, file } = req.params;
  if (!['screenshots', 'videos', 'reports'].includes(kind)) {
    res.status(400).json({ error: 'Invalid artifact kind' });
    return;
  }
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === projectId);
  if (!project) {
    res.status(404).json({ error: 'Project not found' });
    return;
  }
  const dirs = storage.getProjectFolder(project.name, project.id);
  const baseDir =
    kind === 'screenshots' ? dirs.screenshotsDir : kind === 'videos' ? dirs.videosDir : dirs.reportsDir;
  const safeName = path.basename(file);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Artifact not found' });
    return;
  }
  res.sendFile(resolved);
});

// Serve built frontend in production
const webDistDir = path.resolve(process.cwd(), '../web/dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

server.listen(PORT, HOST, () => {
  scheduler.start();
  console.log(`[aio-testing-server] Running at http://${HOST}:${PORT}`);
  console.log(`[aio-testing-server] SQLite DB: ${storage.dbPath}`);
  console.log(`[aio-testing-server] Auth enabled: ${AUTH_ENABLED}`);
});
