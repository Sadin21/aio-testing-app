export type StepType =
  | 'navigate'
  | 'click'
  | 'input'
  | 'select'
  | 'toggle'
  | 'submit'
  | 'hover'
  | 'wait'
  | 'keypress'
  | 'assert_visible'
  | 'assert_text'
  | 'assert_css'
  | 'assert_a11y'
  | 'assertion'
  | 'assert_url'
  | 'scroll'
  | 'screenshot'
  | 'maximize_window'
  | 'file_upload'
  | 'api_request'
  | 'call_scenario';

export type ExploratoryStatus = 'passed' | 'failed' | 'blocked' | 'out_of_scope';
export type RunStatus = 'untested' | 'passed' | 'failed' | 'blocked' | 'out_of_scope' | 'running' | 'stopped';
export type BrowserType = 'chromium' | 'firefox' | 'webkit';
export type ScreenshotMode = 'none' | 'failure_only' | 'all_steps';

export interface SelectorSet {
  primary?: string;
  aria?: string;
  css?: string;
  xpath?: string;
}

export interface StepTarget {
  tagName?: string;
  text?: string;
  innerText?: string;
  selectors?: SelectorSet;
  attributes?: Record<string, string>;
}

export interface TestStep {
  id: string;
  testCaseId: string;
  stepOrder: number;
  type: StepType;
  action?: string;
  selector?: string;
  value?: string;
  url?: string;
  description?: string;
  expectedStepResult?: string;
  calledScenarioId?: string;
  exploratoryStatus?: ExploratoryStatus | null;
  target?: StepTarget;
  raw?: Record<string, unknown>;
}

export interface TestElement {
  id: string;
  testCaseId: string;
  name: string;
  tagName?: string;
  selectors?: SelectorSet;
  attributes?: Record<string, string>;
  usedInStepIds?: string[];
  raw?: Record<string, unknown>;
}

export interface TestCase {
  id: string;
  projectId: string;
  suiteId?: string | null;
  module: string;
  scenarioCode: string;
  name: string;
  description?: string;
  testType: 'positive' | 'negative' | 'edge';
  priority: 'low' | 'medium' | 'high' | 'critical';
  preCondition?: string;
  testData?: string;
  expectedResult?: string;
  actualResult?: string;
  baseUrl?: string;
  platform: 'web' | 'api';
  lastRunStatus: RunStatus;
  apiSpec?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  steps: TestStep[];
  elements: TestElement[];
  createdAt: number;
  updatedAt: number;
}

export interface TestSuite {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AuthRoleDef {
  key: string;
  label?: string;
  description?: string;
}

export interface ProjectSettings {
  headless?: boolean;
  slowMoMs?: number;
  defaultTimeoutMs?: number;
  fallbackTimeoutMs?: number;
  retryCount?: number;
  stopOnFirstFailure?: boolean;
  screenshotMode?: ScreenshotMode;
  recordVideo?: boolean;
  ignoreHTTPSErrors?: boolean;
  browserType?: BrowserType;
  deviceProfileId?: string;
  orientation?: 'portrait' | 'landscape';
  customViewportWidth?: number;
  customViewportHeight?: number;
  customIsMobile?: boolean;
  customHasTouch?: boolean;
  locale?: string;
  timezoneId?: string;
  saveAuthSession?: boolean;
  useAuthSession?: boolean;
  grantGeolocation?: boolean;
  defaultLatitude?: number;
  defaultLongitude?: number;
  authRoles?: AuthRoleDef[];
}

export interface Project {
  id: string;
  name: string;
  version: string;
  description?: string;
  baseUrl: string;
  projectType: 'web' | 'api' | 'hybrid';
  environment: Record<string, string>;
  settings: ProjectSettings;
  folders?: string[];
  folderIcons?: Record<string, string>;
  savedSuites?: unknown[];
  runHistory?: RunSummary[];
  suites: TestSuite[];
  testCases: TestCase[];
  createdAt: number;
  updatedAt: number;
}

export interface GlobalSettings {
  workspaceRootDir?: string;
  language?: 'id' | 'en';
  defaultBrowser?: BrowserType;
  defaultHeadless?: boolean;
  defaultSlowMoMs?: number;
  defaultTimeoutMs?: number;
  defaultScreenshotMode?: ScreenshotMode;
}

export interface StepResult {
  stepId: string;
  stepOrder: number;
  type: StepType;
  status: 'passed' | 'failed' | 'skipped';
  durationMs: number;
  usedSelector?: string;
  selectorType?: string;
  selfHealed?: boolean;
  targetUrl?: string;
  requestPayload?: string;
  responseActual?: string;
  expected?: string;
  attempts?: number;
  consoleErrors?: string[];
  httpErrors?: string[];
  error?: string;
  screenshotPath?: string | null;
  screenshotFile?: string | null;
}

export interface SecurityFinding {
  category: 'header' | 'cookie' | 'mixed_content' | 'leak' | 'xss';
  severity: 'info' | 'low' | 'medium' | 'high';
  title: string;
  detail: string;
  url?: string;
}

export interface RunSummary {
  runId: string;
  projectId: string;
  testCaseId: string;
  scenarioCode: string;
  scenarioName: string;
  browserType: BrowserType;
  status: 'passed' | 'failed' | 'stopped' | 'out_of_scope';
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  videoFile?: string | null;
  securityFindings?: SecurityFinding[];
  stepResults: StepResult[];
}
