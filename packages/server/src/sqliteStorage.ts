import fs from 'node:fs';
import path from 'node:path';
import type { GlobalSettings, Project, TestCase, TestElement, TestStep, TestSuite } from '@aio-testing/shared';
import type { AuthUser, AuthUserRecord, UserRole } from './authService';
import type { SuiteSchedule } from './schedulerService';

interface DatabaseSyncLike {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: unknown[]): unknown;
    all(...params: unknown[]): Record<string, unknown>[];
    get(...params: unknown[]): Record<string, unknown> | undefined;
  };
  close(): void;
}

// Node 22.5+ / 24 built-in SQLite (no native C++ compile step on Windows/macOS)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (filePath: string) => DatabaseSyncLike;
};

export function sanitizeFolderName(name: string, fallback = 'Project'): string {
  const cleaned = (name || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export class SQLiteWorkspaceStorage {
  private db: DatabaseSyncLike;
  public readonly dbPath: string;
  public readonly backupJsonPath: string;
  public readonly workspaceRootDir: string;

  constructor(dataDir: string, workspaceRootDir?: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.dbPath = path.join(dataDir, 'aio_testing_workspace.sqlite');
    this.backupJsonPath = path.join(dataDir, 'workspace_data.json');
    this.workspaceRootDir = workspaceRootDir
      ? path.resolve(workspaceRootDir)
      : path.join(dataDir, 'workspace');
    fs.mkdirSync(this.workspaceRootDir, { recursive: true });

    this.db = new DatabaseSync(this.dbPath);
    this.initDatabase();
  }

  private initDatabase(): void {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS global_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        version TEXT DEFAULT '1.0.0',
        description TEXT,
        base_url TEXT NOT NULL,
        project_type TEXT DEFAULT 'web',
        folders_json TEXT,
        folder_icons_json TEXT,
        environment_json TEXT,
        settings_json TEXT,
        saved_suites_json TEXT,
        run_history_json TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS test_suites (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        description TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS test_cases (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        suite_id TEXT REFERENCES test_suites(id) ON DELETE SET NULL,
        module TEXT NOT NULL,
        scenario_code TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        test_type TEXT DEFAULT 'positive',
        priority TEXT DEFAULT 'high',
        pre_condition TEXT,
        test_data TEXT,
        expected_result TEXT,
        actual_result TEXT,
        base_url TEXT,
        platform TEXT DEFAULT 'web',
        last_run_status TEXT DEFAULT 'untested',
        api_spec_json TEXT,
        meta_json TEXT,
        created_at INTEGER,
        updated_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS test_steps (
        id TEXT PRIMARY KEY,
        test_case_id TEXT NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
        step_order INTEGER NOT NULL,
        type TEXT NOT NULL,
        action TEXT,
        selector TEXT,
        value TEXT,
        url TEXT,
        description TEXT,
        expected_step_result TEXT,
        target_json TEXT,
        raw_json TEXT
      );

      CREATE TABLE IF NOT EXISTS test_elements (
        id TEXT PRIMARY KEY,
        test_case_id TEXT NOT NULL REFERENCES test_cases(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        tag_name TEXT,
        selectors_json TEXT,
        attributes_json TEXT,
        used_in_step_ids_json TEXT,
        raw_json TEXT
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'qa',
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS suite_schedules (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        test_case_ids_json TEXT NOT NULL,
        interval_minutes INTEGER NOT NULL DEFAULT 60,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at INTEGER,
        last_status TEXT,
        next_run_at INTEGER,
        created_at INTEGER NOT NULL
      );
    `);

    this.db.exec(`
      INSERT OR IGNORE INTO schema_meta (key, value) VALUES ('version', '1');
      INSERT OR IGNORE INTO schema_meta (key, value) VALUES ('engine', 'SQLite (Native WAL)');
    `);
  }

  public getProjectFolder(projectName: string, projectId: string): {
    projectDir: string;
    screenshotsDir: string;
    reportsDir: string;
    videosDir: string;
  } {
    const folderName = `${sanitizeFolderName(projectName, 'Project')}_${projectId.slice(-6)}`;
    const projectDir = path.resolve(this.workspaceRootDir, folderName);
    if (!projectDir.startsWith(this.workspaceRootDir + path.sep)) {
      throw new Error('Blocked unsafe project folder path');
    }
    const screenshotsDir = path.join(projectDir, 'screenshots');
    const reportsDir = path.join(projectDir, 'reports');
    const videosDir = path.join(projectDir, 'videos');
    fs.mkdirSync(screenshotsDir, { recursive: true });
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.mkdirSync(videosDir, { recursive: true });
    return { projectDir, screenshotsDir, reportsDir, videosDir };
  }

  public loadWorkspace(): { projects: Project[]; settings: GlobalSettings } {
    const settingsRow = this.db
      .prepare('SELECT value_json FROM global_settings WHERE key = ?')
      .get('default');
    const settings = settingsRow
      ? safeJsonParse<GlobalSettings>(settingsRow.value_json, {})
      : {};

    const projectRows = this.db
      .prepare('SELECT * FROM projects ORDER BY updated_at DESC, created_at DESC')
      .all();

    const suiteStmt = this.db.prepare('SELECT * FROM test_suites WHERE project_id = ? ORDER BY created_at ASC');
    const caseStmt = this.db.prepare('SELECT * FROM test_cases WHERE project_id = ? ORDER BY created_at ASC');
    const stepStmt = this.db.prepare('SELECT * FROM test_steps WHERE test_case_id = ? ORDER BY step_order ASC');
    const elemStmt = this.db.prepare('SELECT * FROM test_elements WHERE test_case_id = ?');

    const projects: Project[] = projectRows.map((p) => {
      const projectId = String(p.id);
      const suites: TestSuite[] = suiteStmt.all(projectId).map((s) => ({
        id: String(s.id),
        projectId: String(s.project_id),
        name: String(s.name),
        description: s.description ? String(s.description) : undefined,
        createdAt: Number(s.created_at || 0),
        updatedAt: Number(s.updated_at || 0)
      }));

      const testCases: TestCase[] = caseStmt.all(projectId).map((tc) => {
        const testCaseId = String(tc.id);
        const steps: TestStep[] = stepStmt.all(testCaseId).map((st) => {
          const raw = safeJsonParse<Record<string, unknown>>(st.raw_json, {});
          return {
            id: String(st.id),
            testCaseId,
            stepOrder: Number(st.step_order || 0),
            type: String(st.type) as TestStep['type'],
            action: st.action ? String(st.action) : undefined,
            selector: st.selector ? String(st.selector) : undefined,
            value: st.value ? String(st.value) : undefined,
            url: st.url ? String(st.url) : undefined,
            description: st.description ? String(st.description) : undefined,
            expectedStepResult: st.expected_step_result ? String(st.expected_step_result) : undefined,
            calledScenarioId: typeof raw.calledScenarioId === 'string' ? raw.calledScenarioId : undefined,
            exploratoryStatus:
              raw.exploratoryStatus === 'passed' ||
              raw.exploratoryStatus === 'failed' ||
              raw.exploratoryStatus === 'blocked'
                ? raw.exploratoryStatus
                : null,
            target: safeJsonParse(st.target_json, undefined),
            raw
          };
        });

        const elements: TestElement[] = elemStmt.all(testCaseId).map((el) => ({
          id: String(el.id),
          testCaseId,
          name: String(el.name),
          tagName: el.tag_name ? String(el.tag_name) : undefined,
          selectors: safeJsonParse(el.selectors_json, undefined),
          attributes: safeJsonParse(el.attributes_json, undefined),
          usedInStepIds: safeJsonParse(el.used_in_step_ids_json, []),
          raw: safeJsonParse(el.raw_json, undefined)
        }));

        return {
          id: testCaseId,
          projectId,
          suiteId: tc.suite_id ? String(tc.suite_id) : null,
          module: String(tc.module),
          scenarioCode: String(tc.scenario_code),
          name: String(tc.name),
          description: tc.description ? String(tc.description) : undefined,
          testType: (tc.test_type as TestCase['testType']) || 'positive',
          priority: (tc.priority as TestCase['priority']) || 'high',
          preCondition: tc.pre_condition ? String(tc.pre_condition) : undefined,
          testData: tc.test_data ? String(tc.test_data) : undefined,
          expectedResult: tc.expected_result ? String(tc.expected_result) : undefined,
          actualResult: tc.actual_result ? String(tc.actual_result) : undefined,
          baseUrl: tc.base_url ? String(tc.base_url) : undefined,
          platform: (tc.platform as TestCase['platform']) || 'web',
          lastRunStatus: (tc.last_run_status as TestCase['lastRunStatus']) || 'untested',
          apiSpec: safeJsonParse(tc.api_spec_json, null),
          meta: safeJsonParse(tc.meta_json, null),
          steps,
          elements,
          createdAt: Number(tc.created_at || 0),
          updatedAt: Number(tc.updated_at || 0)
        };
      });

      return {
        id: projectId,
        name: String(p.name),
        version: p.version ? String(p.version) : '1.0.0',
        description: p.description ? String(p.description) : undefined,
        baseUrl: String(p.base_url),
        projectType: (p.project_type as Project['projectType']) || 'web',
        folders: safeJsonParse(p.folders_json, []),
        folderIcons: safeJsonParse(p.folder_icons_json, {}),
        environment: safeJsonParse(p.environment_json, {}),
        settings: safeJsonParse(p.settings_json, {}),
        savedSuites: safeJsonParse(p.saved_suites_json, []),
        runHistory: safeJsonParse(p.run_history_json, []),
        suites,
        testCases,
        createdAt: Number(p.created_at || 0),
        updatedAt: Number(p.updated_at || 0)
      };
    });

    return { projects, settings };
  }

  public saveWorkspace(projects: Project[], settings?: GlobalSettings): void {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      if (settings) {
        this.db
          .prepare('INSERT OR REPLACE INTO global_settings (key, value_json) VALUES (?, ?)')
          .run('default', JSON.stringify(settings));
      }

      const incomingIds = new Set(projects.map((p) => p.id));
      const existingRows = this.db.prepare('SELECT id FROM projects').all();
      const deleteProjStmt = this.db.prepare('DELETE FROM projects WHERE id = ?');
      for (const row of existingRows) {
        if (!incomingIds.has(String(row.id))) {
          deleteProjStmt.run(String(row.id));
        }
      }

      const upsertProject = this.db.prepare(`
        INSERT OR REPLACE INTO projects (
          id, name, version, description, base_url, project_type,
          folders_json, folder_icons_json, environment_json, settings_json,
          saved_suites_json, run_history_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const deleteSuites = this.db.prepare('DELETE FROM test_suites WHERE project_id = ?');
      const deleteCases = this.db.prepare('DELETE FROM test_cases WHERE project_id = ?');
      const insertSuite = this.db.prepare(`
        INSERT INTO test_suites (id, project_id, name, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const insertCase = this.db.prepare(`
        INSERT INTO test_cases (
          id, project_id, suite_id, module, scenario_code, name, description,
          test_type, priority, pre_condition, test_data, expected_result, actual_result,
          base_url, platform, last_run_status, api_spec_json, meta_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertStep = this.db.prepare(`
        INSERT INTO test_steps (
          id, test_case_id, step_order, type, action, selector, value, url,
          description, expected_step_result, target_json, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertElement = this.db.prepare(`
        INSERT INTO test_elements (
          id, test_case_id, name, tag_name, selectors_json, attributes_json, used_in_step_ids_json, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);

      for (const proj of projects) {
        upsertProject.run(
          proj.id,
          proj.name,
          proj.version || '1.0.0',
          proj.description ?? null,
          proj.baseUrl || '',
          proj.projectType || 'web',
          JSON.stringify(proj.folders || []),
          JSON.stringify(proj.folderIcons || {}),
          JSON.stringify(proj.environment || {}),
          JSON.stringify(proj.settings || {}),
          JSON.stringify(proj.savedSuites || []),
          JSON.stringify(proj.runHistory || []),
          proj.createdAt || Date.now(),
          proj.updatedAt || Date.now()
        );

        deleteSuites.run(proj.id);
        deleteCases.run(proj.id);

        for (const suite of proj.suites || []) {
          insertSuite.run(
            suite.id,
            proj.id,
            suite.name,
            suite.description ?? null,
            suite.createdAt || Date.now(),
            suite.updatedAt || Date.now()
          );
        }

        for (const tc of proj.testCases || []) {
          insertCase.run(
            tc.id,
            proj.id,
            tc.suiteId ?? null,
            tc.module || 'General',
            tc.scenarioCode || 'TS-001',
            tc.name,
            tc.description ?? null,
            tc.testType || 'positive',
            tc.priority || 'high',
            tc.preCondition ?? null,
            tc.testData ?? null,
            tc.expectedResult ?? null,
            tc.actualResult ?? null,
            tc.baseUrl ?? null,
            tc.platform || 'web',
            tc.lastRunStatus || 'untested',
            tc.apiSpec ? JSON.stringify(tc.apiSpec) : null,
            tc.meta ? JSON.stringify(tc.meta) : null,
            tc.createdAt || Date.now(),
            tc.updatedAt || Date.now()
          );

          for (let i = 0; i < (tc.steps || []).length; i++) {
            const st = tc.steps[i];
            const rawMerged = {
              ...(st.raw || {}),
              ...(st.calledScenarioId ? { calledScenarioId: st.calledScenarioId } : {}),
              ...(st.exploratoryStatus !== undefined ? { exploratoryStatus: st.exploratoryStatus } : {})
            };
            insertStep.run(
              st.id,
              tc.id,
              st.stepOrder ?? i + 1,
              st.type,
              st.action ?? null,
              st.selector ?? null,
              st.value ?? null,
              st.url ?? null,
              st.description ?? null,
              st.expectedStepResult ?? null,
              st.target ? JSON.stringify(st.target) : null,
              JSON.stringify(rawMerged)
            );
          }

          for (const el of tc.elements || []) {
            insertElement.run(
              el.id,
              tc.id,
              el.name,
              el.tagName ?? null,
              el.selectors ? JSON.stringify(el.selectors) : null,
              el.attributes ? JSON.stringify(el.attributes) : null,
              JSON.stringify(el.usedInStepIds || []),
              el.raw ? JSON.stringify(el.raw) : null
            );
          }
        }

        // Mirror project directories (1 Project = 1 Folder)
        this.getProjectFolder(proj.name, proj.id);
      }

      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }

    // Dual-redundancy JSON backup
    try {
      const payload = JSON.stringify({ projects, settings: settings || {} }, null, 2);
      fs.writeFileSync(this.backupJsonPath, payload, 'utf-8');
    } catch {
      // Secondary backup failure should not fail primary SQLite save
    }
  }

  public getStats(): Record<string, unknown> {
    const count = (table: string): number => {
      const row = this.db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get();
      return Number(row?.cnt || 0);
    };
    const fileSize = fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0;
    return {
      dbPath: this.dbPath,
      workspaceRootDir: this.workspaceRootDir,
      fileSizeBytes: fileSize,
      projects: count('projects'),
      testSuites: count('test_suites'),
      testCases: count('test_cases'),
      testSteps: count('test_steps'),
      testElements: count('test_elements'),
      users: count('users'),
      schedules: count('suite_schedules')
    };
  }

  // --- Users (Multi-User Auth & Role Access) ---
  public listUsers(): AuthUser[] {
    return this.db
      .prepare('SELECT id, username, role, created_at FROM users ORDER BY created_at ASC')
      .all()
      .map((r) => ({
        id: String(r.id),
        username: String(r.username),
        role: (String(r.role) as UserRole) || 'qa',
        createdAt: Number(r.created_at || 0)
      }));
  }

  public findUserByUsername(username: string): AuthUserRecord | null {
    const r = this.db
      .prepare('SELECT id, username, password_hash, role, created_at FROM users WHERE username = ?')
      .get(username);
    if (!r) return null;
    return {
      id: String(r.id),
      username: String(r.username),
      passwordHash: String(r.password_hash),
      role: (String(r.role) as UserRole) || 'qa',
      createdAt: Number(r.created_at || 0)
    };
  }

  public upsertUser(user: AuthUserRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO users (id, username, password_hash, role, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(user.id, user.username, user.passwordHash, user.role, user.createdAt);
  }

  public deleteUser(id: string): void {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }

  // --- Test Suite Scheduler ---
  public listSchedules(projectId?: string): SuiteSchedule[] {
    const rows = projectId
      ? this.db
          .prepare('SELECT * FROM suite_schedules WHERE project_id = ? ORDER BY created_at DESC')
          .all(projectId)
      : this.db.prepare('SELECT * FROM suite_schedules ORDER BY created_at DESC').all();

    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      name: String(r.name),
      testCaseIds: safeJsonParse<string[]>(r.test_case_ids_json, []),
      intervalMinutes: Number(r.interval_minutes || 60),
      enabled: Boolean(r.enabled),
      lastRunAt: r.last_run_at ? Number(r.last_run_at) : null,
      lastStatus: (r.last_status ? String(r.last_status) : null) as SuiteSchedule['lastStatus'],
      nextRunAt: r.next_run_at ? Number(r.next_run_at) : null,
      createdAt: Number(r.created_at || 0)
    }));
  }

  public upsertSchedule(schedule: SuiteSchedule): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO suite_schedules (
          id, project_id, name, test_case_ids_json, interval_minutes,
          enabled, last_run_at, last_status, next_run_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        schedule.id,
        schedule.projectId,
        schedule.name,
        JSON.stringify(schedule.testCaseIds || []),
        schedule.intervalMinutes,
        schedule.enabled ? 1 : 0,
        schedule.lastRunAt ?? null,
        schedule.lastStatus ?? null,
        schedule.nextRunAt ?? null,
        schedule.createdAt
      );
  }

  public deleteSchedule(id: string): void {
    this.db.prepare('DELETE FROM suite_schedules WHERE id = ?').run(id);
  }
}
