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
  Clock
} from 'lucide-react';
import { useWorkspaceStore } from './store';
import type { BrowserType, ExploratoryStatus, StepType, TestStep } from './types';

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
  'assert_visible',
  'assert_text',
  'assertion',
  'assert_url',
  'call_scenario'
];

export function App() {
  const {
    projects,
    activeProjectId,
    activeTestCaseId,
    dbStats,
    running,
    paused,
    liveResults,
    lastSummary,
    error,
    loadWorkspace,
    setActiveProject,
    setActiveTestCase,
    createProject,
    deleteProject,
    updateProject,
    createTestCase,
    deleteTestCase,
    updateSteps,
    runActiveTestCase,
    pauseRun,
    resumeRun,
    stopRun,
    applyLiveProgress
  } = useWorkspaceStore();

  const [tab, setTab] = useState<'steps' | 'results' | 'api' | 'settings' | 'tutorial'>('steps');
  const [apiMethod, setApiMethod] = useState<'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'>('GET');
  const [apiEndpoint, setApiEndpoint] = useState('https://httpbin.org/get');
  const [apiBody, setApiBody] = useState('');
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
  const [recording, setRecording] = useState(false);
  const [extClients, setExtClients] = useState(0);
  const [devices, setDevices] = useState<Array<{ id: string; label: string }>>([]);
  const [authInfo, setAuthInfo] = useState<{ exists: boolean; cookieCount: number; originCount: number } | null>(null);

  useEffect(() => {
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
  }, [loadWorkspace, applyLiveProgress]);

  useEffect(() => {
    if (!activeProjectId) {
      setAuthInfo(null);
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

  const handleMoveStep = (index: number, delta: number) => {
    if (!activeTestCase) return;
    const target = index + delta;
    if (target < 0 || target >= activeTestCase.steps.length) return;
    const copy = [...activeTestCase.steps];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    void updateSteps(activeTestCase.id, copy);
  };

  const handleDeleteStep = (stepId: string) => {
    if (!activeTestCase) return;
    void updateSteps(
      activeTestCase.id,
      activeTestCase.steps.filter((s) => s.id !== stepId)
    );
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

  const displayedResults = lastSummary?.stepResults || liveResults;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <strong>AIO Testing App</strong>
          <span className="badge">v0.1.0</span>
        </div>

        <div className="section">
          <div className="section-title">Projects</div>
          <div className="form-stack">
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
              className="btn primary"
              onClick={() => {
                if (!newProjName.trim()) return;
                void createProject(newProjName, newProjUrl);
                setNewProjName('');
              }}
            >
              <Plus size={14} /> Tambah Project
            </button>
          </div>
          <ul className="list">
            {projects.map((p) => (
              <li
                key={p.id}
                className={p.id === activeProjectId ? 'active' : ''}
                onClick={() => setActiveProject(p.id)}
              >
                <span className="ellipsis">{p.name}</span>
                <button
                  className="icon-btn"
                  title="Hapus project"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteProject(p.id);
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        </div>

        {activeProject && (
          <div className="section">
            <div className="section-title">Test Cases</div>
            <div className="form-row">
              <input
                placeholder="Nama scenario..."
                value={newTcName}
                onChange={(e) => setNewTcName(e.target.value)}
              />
              <button
                className="btn primary"
                title="Tambah Test Case"
                onClick={() => {
                  if (!newTcName.trim()) return;
                  void createTestCase(newTcName, '');
                  setNewTcName('');
                }}
              >
                <Plus size={14} />
              </button>
            </div>
            <ul className="list">
              {activeProject.testCases.map((tc) => (
                <li
                  key={tc.id}
                  className={tc.id === activeTestCaseId ? 'active' : ''}
                  onClick={() => setActiveTestCase(tc.id)}
                >
                  <div className="tc-item">
                    <span className={`dot ${tc.lastRunStatus}`} />
                    <span className="ellipsis">
                      {tc.scenarioCode}: {tc.name}
                    </span>
                  </div>
                  <button
                    className="icon-btn"
                    title="Hapus test case"
                    onClick={(e) => {
                      e.stopPropagation();
                      void deleteTestCase(tc.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {dbStats && (
          <div className="stats-footer">
            <Database size={13} />
            <span>
              SQLite WAL · {dbStats.projects}P / {dbStats.testCases}TC / {dbStats.testSteps}S
            </span>
          </div>
        )}
      </aside>

      <main className="workspace">
        <header className="topbar">
          <div>
            <h1>{activeTestCase ? `${activeTestCase.scenarioCode} — ${activeTestCase.name}` : activeProject?.name || 'Pilih atau buat Project'}</h1>
            {activeProject && <div className="subtitle">{activeProject.baseUrl}</div>}
          </div>

          <div className="controls">
            <select
              value={browser}
              onChange={(e) => setBrowser(e.target.value as BrowserType)}
              disabled={running || recording}
            >
              <option value="chromium">Chromium</option>
              <option value="firefox">Firefox</option>
              <option value="webkit">WebKit</option>
            </select>

            <button
              className={recording ? 'btn danger' : 'btn'}
              disabled={!activeTestCase || running}
              onClick={() => void handleToggleRecord()}
              title={`Chrome Extension WS clients: ${extClients}`}
            >
              <Circle size={12} fill={recording ? '#fff' : '#f43f5e'} color={recording ? '#fff' : '#f43f5e'} />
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
                <Play size={14} /> Run
              </button>
            ) : (
              <>
                {!paused ? (
                  <button className="btn" onClick={() => void pauseRun()}>
                    <Pause size={14} /> Pause
                  </button>
                ) : (
                  <button className="btn success" onClick={() => void resumeRun()}>
                    <Play size={14} /> Resume
                  </button>
                )}
                <button className="btn danger" onClick={() => void stopRun()}>
                  <Square size={14} /> Stop
                </button>
              </>
            )}
          </div>
        </header>

        {error && <div className="alert error">{error}</div>}

        <nav className="tabs">
          <button className={tab === 'steps' ? 'active' : ''} onClick={() => setTab('steps')}>
            <ListChecks size={14} /> Steps ({activeTestCase?.steps.length || 0})
          </button>
          <button className={tab === 'results' ? 'active' : ''} onClick={() => setTab('results')}>
            <History size={14} /> Results & History
          </button>
          <button className={tab === 'api' ? 'active' : ''} onClick={() => setTab('api')}>
            API & Export
          </button>
          <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>
            <Settings size={14} /> Settings & Env
          </button>
          <button className={tab === 'tutorial' ? 'active' : ''} onClick={() => setTab('tutorial')}>
            Panduan
          </button>
        </nav>

        <section className="content">
          {tab === 'steps' && activeTestCase && (
            <div className="panel">
              <div className="panel-header">
                <h3>Test Steps (F-01, F-05 call_scenario, F-06 Exploratory)</h3>
                <button className="btn primary" onClick={handleAddStep}>
                  <Plus size={14} /> Tambah Step
                </button>
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Type</th>
                    <th>Selector / URL / Target</th>
                    <th>Value / Expected</th>
                    <th>Exploratory</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {activeTestCase.steps.map((st, idx) => (
                    <tr key={st.id}>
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
                        {st.type === 'call_scenario' ? (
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
                          <input
                            placeholder="https://... atau {{BASE_URL}}"
                            value={st.url || ''}
                            onChange={(e) => handleStepPatch(st.id, { url: e.target.value })}
                          />
                        ) : (
                          <input
                            placeholder="CSS / ARIA / XPath selector..."
                            value={st.selector || ''}
                            onChange={(e) => handleStepPatch(st.id, { selector: e.target.value })}
                          />
                        )}
                      </td>
                      <td>
                        <input
                          placeholder="Value / text / ms..."
                          value={st.value || ''}
                          onChange={(e) => handleStepPatch(st.id, { value: e.target.value })}
                        />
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
                        </select>
                      </td>
                      <td className="actions-cell">
                        <button className="icon-btn" onClick={() => handleMoveStep(idx, -1)}>
                          <ArrowUp size={13} />
                        </button>
                        <button className="icon-btn" onClick={() => handleMoveStep(idx, 1)}>
                          <ArrowDown size={13} />
                        </button>
                        <button className="icon-btn" onClick={() => handleDeleteStep(st.id)}>
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'results' && (
            <div className="panel">
              <div className="panel-header">
                <h3>
                  Hasil Eksekusi {running ? '(Sedang berjalan...)' : lastSummary ? `(${lastSummary.status.toUpperCase()} · ${lastSummary.durationMs}ms)` : ''}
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
                      </div>
                      {r.usedSelector && <div className="code">{r.usedSelector}</div>}
                      {r.error && <div className="error-text">{r.error}</div>}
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
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        projectId: activeProject.id,
                        spec: {
                          method: apiMethod,
                          endpoint: apiEndpoint,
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
              {apiMethod !== 'GET' && (
                <textarea
                  rows={4}
                  style={{
                    width: '100%',
                    background: '#0f172a',
                    color: '#f1f5f9',
                    border: '1px solid #334155',
                    borderRadius: 6,
                    padding: 8,
                    marginBottom: 10,
                    fontFamily: 'monospace'
                  }}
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
                </div>
              )}

              <h4>Export & Bundle (F-04, F-17, F-18, F-20)</h4>
              <div className="form-row" style={{ flexWrap: 'wrap' }}>
                <a className="btn primary" href={`/api/projects/${activeProject.id}/export-bundle`}>
                  Download .testaccino
                </a>
                {activeTestCase && (
                  <a
                    className="btn"
                    href={`/api/projects/${activeProject.id}/export-bdd/${activeTestCase.id}`}
                  >
                    Download .feature (BDD)
                  </a>
                )}
                <a className="btn" href={`/api/projects/${activeProject.id}/export-csv`}>
                  Download Excel CSV
                </a>
                <a
                  className="btn"
                  href={`/api/projects/${activeProject.id}/export-report-html`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open HTML / PDF Report
                </a>
                <button
                  className="btn"
                  onClick={() => {
                    void fetch(`/api/projects/${activeProject.id}/export-playwright`, { method: 'POST' })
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
              </div>
              {exportMsg && <div className="muted" style={{ marginTop: 8 }}>{exportMsg}</div>}
            </div>
          )}

          {tab === 'tutorial' && (
            <div className="panel">
              <h3>Panduan Cepat AIO Testing App (Windows & macOS)</h3>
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
                        void fetch(`/api/auth/${activeProject.id}`, { method: 'DELETE' }).then(() =>
                          setAuthInfo({ exists: false, cookieCount: 0, originCount: 0 })
                        );
                      }}
                    >
                      Hapus Session
                    </button>
                  )}
                </div>
              )}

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
    </div>
  );
}
