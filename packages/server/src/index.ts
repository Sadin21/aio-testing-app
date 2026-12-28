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

const PORT = Number(process.env.PORT || 4170);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = process.env.DATA_DIR || path.resolve(process.cwd(), '../../data');
const WORKSPACE_DIR = process.env.WORKSPACE_DIR || undefined;

const storage = new SQLiteWorkspaceStorage(DATA_DIR, WORKSPACE_DIR);
const chromeRecorder = new ChromeRecorder();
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

function getAuthSessionPath(project: Project): string {
  const dirs = storage.getProjectFolder(project.name, project.id);
  return path.join(dirs.projectDir, 'auth_session.json');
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
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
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
  res.json({ ok: true, service: 'aio-testing-server', version: '0.1.0', mode: 'web-local' });
});

app.get('/api/db/stats', (_req, res) => {
  res.json({ success: true, stats: storage.getStats() });
});

// Full workspace read/write
app.get('/api/workspace', (_req, res) => {
  res.json({ success: true, ...getWorkspace() });
});

app.put('/api/workspace', (req, res) => {
  const body = req.body as { projects?: Project[]; settings?: GlobalSettings };
  if (!Array.isArray(body?.projects)) {
    res.status(400).json({ success: false, error: 'projects must be an array' });
    return;
  }
  storage.saveWorkspace(body.projects, body.settings);
  res.json({ success: true, stats: storage.getStats() });
});

// Project CRUD convenience endpoints
app.post('/api/projects', (req, res) => {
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

app.delete('/api/projects/:id', (req, res) => {
  const { projects, settings } = getWorkspace();
  const next = projects.filter((p) => p.id !== req.params.id);
  storage.saveWorkspace(next, settings);
  res.json({ success: true });
});

// Run Playwright scenario (supports F-05 call_scenario expansion + F-06 exploratory status)
app.post('/api/run', async (req, res) => {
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

  const expandedSteps = expandScenarioSteps(tc.steps || [], project.testCases, tc.id, 8);
  const dirs = storage.getProjectFolder(project.name, project.id);
  const runId = `run_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;

  broadcast('runner:started', { runId, projectId: project.id, testCaseId: tc.id });
  const summary: RunSummary = await runPlayback(expandedSteps, {
    runId,
    projectId: project.id,
    testCaseId: tc.id,
    scenarioCode: tc.scenarioCode,
    scenarioName: tc.name,
    baseUrl: tc.baseUrl || project.baseUrl,
    browserType: browserType || project.settings.browserType || settings.defaultBrowser || 'chromium',
    settings: project.settings,
    env: project.environment,
    screenshotsDir: dirs.screenshotsDir,
    videosDir: dirs.videosDir,
    authSessionPath: getAuthSessionPath(project),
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

// Auth Session (storageState) endpoints (F-14)
app.get('/api/auth/:projectId/info', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const sessionPath = getAuthSessionPath(project);
  if (!fs.existsSync(sessionPath)) {
    res.json({ success: true, exists: false, cookieCount: 0, originCount: 0 });
    return;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(sessionPath, 'utf-8')) as {
      cookies?: unknown[];
      origins?: unknown[];
    };
    res.json({
      success: true,
      exists: true,
      cookieCount: Array.isArray(parsed.cookies) ? parsed.cookies.length : 0,
      originCount: Array.isArray(parsed.origins) ? parsed.origins.length : 0
    });
  } catch {
    res.json({ success: true, exists: false, cookieCount: 0, originCount: 0 });
  }
});

app.delete('/api/auth/:projectId', (req, res) => {
  const { projects } = getWorkspace();
  const project = projects.find((p) => p.id === req.params.projectId);
  if (!project) {
    res.status(404).json({ success: false, error: 'Project not found' });
    return;
  }
  const sessionPath = getAuthSessionPath(project);
  if (fs.existsSync(sessionPath)) fs.unlinkSync(sessionPath);
  res.json({ success: true });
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
  console.log(`[aio-testing-server] Running at http://${HOST}:${PORT}`);
  console.log(`[aio-testing-server] SQLite DB: ${storage.dbPath}`);
});
