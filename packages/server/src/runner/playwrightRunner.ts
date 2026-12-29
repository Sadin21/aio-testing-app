import fs from 'node:fs';
import path from 'node:path';
import type { Browser, Locator, Page } from 'playwright';
import { chromium, firefox, webkit } from 'playwright';
import {
  interpolateVariables,
  resolveDeviceEmulationContext,
  type BrowserType,
  type ProjectSettings,
  type RunSummary,
  type SecurityFinding,
  type StepResult,
  type TestStep
} from '@aio-testing/shared';

interface LocateResult {
  locator: Locator;
  resolvedSelector: string;
  selectorType: string;
}

const activeBrowsers = new Set<Browser>();
const pauseResolvers = new Set<() => void>();
let isStopped = false;
let isPaused = false;
let activeRuns = 0;

export function pausePlayback(): void {
  isPaused = true;
}

export function resumePlayback(): void {
  isPaused = false;
  const resolvers = Array.from(pauseResolvers);
  pauseResolvers.clear();
  for (const r of resolvers) r();
}

export async function stopPlayback(): Promise<void> {
  isStopped = true;
  resumePlayback();
  const browsers = Array.from(activeBrowsers);
  activeBrowsers.clear();
  await Promise.all(
    browsers.map(async (b) => {
      try {
        await b.close();
      } catch {
        // Ignore close errors
      }
    })
  );
}

async function waitIfPaused(): Promise<void> {
  if (!isPaused || isStopped) return;
  await new Promise<void>((resolve) => {
    pauseResolvers.add(resolve);
  });
}

function escapeAttr(v: string): string {
  return String(v ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Tiered selector fallback:
 * primary -> aria -> css -> xpath -> [name] -> [placeholder] -> visible text (<= 80 chars)
 */
async function locateWithFallback(page: Page, step: TestStep, timeoutMs: number): Promise<LocateResult> {
  const target = step.target || {};
  const selectors = target.selectors || {};
  const candidates: Array<{ type: string; selector?: string }> = [
    { type: 'primary', selector: selectors.primary || step.selector },
    { type: 'aria', selector: selectors.aria },
    { type: 'css', selector: selectors.css },
    { type: 'xpath', selector: selectors.xpath }
  ];

  if (target.attributes?.name) {
    candidates.push({
      type: 'attr:name',
      selector: `${target.tagName || 'input'}[name="${escapeAttr(target.attributes.name)}"]`
    });
  }
  if (target.attributes?.placeholder) {
    candidates.push({
      type: 'attr:placeholder',
      selector: `${target.tagName || 'input'}[placeholder="${escapeAttr(target.attributes.placeholder)}"]`
    });
  }
  const fallbackText = String(target.text || target.innerText || '').trim();
  if (fallbackText && fallbackText.length <= 80) {
    candidates.push({ type: 'text', selector: `text="${escapeAttr(fallbackText)}"` });
  }

  const errors: string[] = [];
  const effectiveTimeout = Math.max(1500, timeoutMs);

  for (const cand of candidates) {
    const sel = cand.selector?.trim();
    if (!sel) continue;
    try {
      const locator =
        cand.type === 'xpath' && !sel.startsWith('xpath=')
          ? page.locator(`xpath=${sel}`)
          : page.locator(sel);
      await locator.first().waitFor({ state: 'visible', timeout: effectiveTimeout });
      return { locator: locator.first(), resolvedSelector: sel, selectorType: cand.type };
    } catch (err) {
      const msg = err instanceof Error ? err.message.split('\n')[0] : String(err);
      errors.push(`[${cand.type}: "${sel}"] -> ${msg}`);
    }
  }

  throw new Error(
    errors.length > 0
      ? `All selector strategies failed:\n${errors.join('\n')}`
      : 'Step has no selector defined.'
  );
}

export interface RunPlaybackOptions {
  runId: string;
  projectId: string;
  testCaseId: string;
  scenarioCode: string;
  scenarioName: string;
  baseUrl?: string;
  browserType?: BrowserType;
  settings?: ProjectSettings;
  env?: Record<string, string>;
  screenshotsDir: string;
  videosDir: string;
  uploadsDir?: string;
  authSessionPath?: string;
  geoOverride?: 'allow' | 'deny' | null;
  viewportOverride?: {
    label?: string;
    width: number;
    height: number;
    isMobile?: boolean;
    hasTouch?: boolean;
  } | null;
  onProgress?: (event: {
    runId: string;
    stepIndex: number;
    totalSteps: number;
    result: StepResult;
  }) => void;
}

export async function runPlayback(steps: TestStep[], options: RunPlaybackOptions): Promise<RunSummary> {
  if (activeRuns === 0) {
    isStopped = false;
    isPaused = false;
    pauseResolvers.clear();
  }
  activeRuns++;

  const startedAt = Date.now();
  const cfg = options.settings || {};
  const browserType: BrowserType = options.browserType || cfg.browserType || 'chromium';
  const headless = cfg.headless ?? false;
  const slowMo = cfg.slowMoMs ?? 150;
  const timeoutMs = cfg.defaultTimeoutMs ?? 15000;
  const fallbackTimeoutMs = cfg.fallbackTimeoutMs ?? 5000;
  const retryCount = Math.max(0, Math.min(3, cfg.retryCount ?? 1));
  const stopOnFirstFailure = cfg.stopOnFirstFailure ?? false;
  const screenshotMode = cfg.screenshotMode ?? 'failure_only';
  const recordVideo = cfg.recordVideo ?? false;
  // Security improvement over reference app: default ignoreHTTPSErrors to false
  const ignoreHTTPSErrors = cfg.ignoreHTTPSErrors ?? false;

  const launcher = browserType === 'firefox' ? firefox : browserType === 'webkit' ? webkit : chromium;
  let browser: Browser | null = null;
  let videoFile: string | null = null;
  const stepResults: StepResult[] = [];
  const securityFindings: SecurityFinding[] = [];
  const seenFindingKeys = new Set<string>();
  const addSecurityFinding = (finding: SecurityFinding) => {
    if (securityFindings.length >= 50) return;
    const key = `${finding.category}|${finding.title}|${finding.url || ''}`;
    if (seenFindingKeys.has(key)) return;
    seenFindingKeys.add(key);
    securityFindings.push(finding);
  };
  const isHttpsUsed = new Set<string>();
  const isXssScenario =
    /xss/i.test(options.scenarioCode) ||
    /xss/i.test(options.scenarioName) ||
    steps.some((s) => /<script\b|onerror\s*=|onload\s*=|javascript:|alert\s*\(/i.test(String(s.value || '')));
  const secretQueryRe = /[?&](access_token|id_token|auth_token|api_key|apikey|password|passwd|secret|bearer)=([^&#]+)/i;
  const jwtRe = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/;
  const bearerRe = /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/i;
  const kvSecretRe = /\b(password|passwd|api_key|apikey|client_secret)\s*[:=]\s*[^\s,'"}]{4,}/i;
  const detectSecretLeak = (text: string): string | null => {
    if (jwtRe.test(text)) return 'JWT token pattern detected';
    if (bearerRe.test(text)) return 'Bearer token pattern detected';
    const kvMatch = text.match(kvSecretRe);
    if (kvMatch) return `Sensitive key "${kvMatch[1]}" value detected`;
    return null;
  };

  const captureShot = async (page: Page, stepOrder: number): Promise<{ path: string; file: string } | null> => {
    try {
      fs.mkdirSync(options.screenshotsDir, { recursive: true });
      const file = `${options.runId}_step_${String(stepOrder).padStart(2, '0')}.png`;
      const fullPath = path.join(options.screenshotsDir, file);
      const origViewport = page.viewportSize();
      const fitHeight = await page
        .evaluate(() => {
          let maxH = document.documentElement.scrollHeight;
          for (const el of document.querySelectorAll('*')) {
            const s = getComputedStyle(el);
            if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20) {
              const top = el.getBoundingClientRect().top + window.scrollY;
              const needed = Math.ceil(top + el.scrollHeight);
              if (needed > maxH) maxH = needed;
            }
          }
          return Math.min(maxH + 24, 8000);
        })
        .catch(() => 0);
      if (origViewport && fitHeight > origViewport.height) {
        await page.setViewportSize({ width: origViewport.width, height: fitHeight });
        await page.waitForTimeout(200);
      }
      await page.screenshot({ path: fullPath, fullPage: true });
      if (origViewport && fitHeight > origViewport.height) {
        await page.setViewportSize(origViewport);
      }
      return { path: fullPath, file };
    } catch {
      return null;
    }
  };

  try {
    try {
      browser = await launcher.launch({ headless, slowMo });
    } catch (launchErr) {
      const msg = launchErr instanceof Error ? launchErr.message : String(launchErr);
      if (msg.includes('Executable doesn') || msg.includes('playwright install')) {
        throw new Error(
          `Playwright browser "${browserType}" belum terinstal. Jalankan: npx playwright install ${browserType}`
        );
      }
      throw launchErr;
    }

    activeBrowsers.add(browser);
    const deviceCtx = resolveDeviceEmulationContext(cfg);
    const hasAuthState =
      Boolean(cfg.useAuthSession && options.authSessionPath && fs.existsSync(options.authSessionPath));
    const shouldGrantGeo =
      options.geoOverride === 'allow'
        ? true
        : options.geoOverride === 'deny'
          ? false
          : Boolean(cfg.grantGeolocation);
    const geoLat = typeof cfg.defaultLatitude === 'number' ? cfg.defaultLatitude : -6.2088;
    const geoLng = typeof cfg.defaultLongitude === 'number' ? cfg.defaultLongitude : 106.8456;
    const context = await browser.newContext({
      viewport: options.viewportOverride
        ? { width: options.viewportOverride.width, height: options.viewportOverride.height }
        : deviceCtx.viewport,
      deviceScaleFactor: deviceCtx.deviceScaleFactor,
      isMobile:
        options.viewportOverride?.isMobile !== undefined
          ? options.viewportOverride.isMobile
          : deviceCtx.isMobile,
      hasTouch:
        options.viewportOverride?.hasTouch !== undefined
          ? options.viewportOverride.hasTouch
          : deviceCtx.hasTouch,
      userAgent: deviceCtx.userAgent,
      locale: deviceCtx.locale,
      timezoneId: deviceCtx.timezoneId,
      ignoreHTTPSErrors: deviceCtx.ignoreHTTPSErrors,
      ...(shouldGrantGeo
        ? { permissions: ['geolocation'], geolocation: { latitude: geoLat, longitude: geoLng } }
        : {}),
      ...(hasAuthState && options.authSessionPath ? { storageState: options.authSessionPath } : {}),
      ...(recordVideo
        ? { recordVideo: { dir: options.videosDir, size: { width: 1280, height: 720 } } }
        : {})
    });
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);

    // Collect console errors, failed HTTP responses & passive security findings
    let stepConsoleErrors: string[] = [];
    let stepHttpErrors: string[] = [];
    let stepXssDialogs: string[] = [];
    if (isXssScenario) {
      page.on('dialog', async (dialog) => {
        const msg = `${dialog.type()}: ${dialog.message().slice(0, 120)}`;
        stepXssDialogs.push(msg);
        addSecurityFinding({
          category: 'xss',
          severity: 'high',
          title: 'XSS script executed (browser dialog)',
          detail: msg,
          url: page.url()
        });
        await dialog.dismiss().catch(() => {});
      });
    }
    page.on('console', (msg) => {
      const rawText = msg.text();
      if (msg.type() === 'error') {
        const text = rawText.slice(0, 200);
        if (stepConsoleErrors.length < 5) stepConsoleErrors.push(text);
      }
      const leak = detectSecretLeak(rawText);
      if (leak) {
        addSecurityFinding({
          category: 'leak',
          severity: 'medium',
          title: 'Sensitive data in browser console',
          detail: `${leak} (value masked)`,
          url: page.url()
        });
      }
    });
    page.on('response', (res) => {
      const resUrl = res.url();
      const statusCode = res.status();
      if (statusCode >= 400) {
        const entry = `HTTP ${statusCode} ${resUrl.slice(0, 120)}`;
        if (stepHttpErrors.length < 5) stepHttpErrors.push(entry);
      }
      try {
        const parsed = new URL(resUrl);
        if (parsed.protocol === 'https:') {
          isHttpsUsed.add(parsed.hostname);
        }
        const qMatch = resUrl.match(secretQueryRe);
        if (qMatch) {
          addSecurityFinding({
            category: 'leak',
            severity: 'high',
            title: 'Sensitive parameter in URL',
            detail: `Query param "${qMatch[1]}" present in URL (value masked)`,
            url: `${parsed.origin}${parsed.pathname}`
          });
        } else if (jwtRe.test(resUrl)) {
          addSecurityFinding({
            category: 'leak',
            severity: 'high',
            title: 'JWT token in URL',
            detail: 'JWT pattern detected in URL (value masked)',
            url: `${parsed.origin}${parsed.pathname}`
          });
        }
        const pageUrl = page.url();
        if (pageUrl.startsWith('https://') && parsed.protocol === 'http:' && res.request().resourceType() !== 'document') {
          addSecurityFinding({
            category: 'mixed_content',
            severity: 'medium',
            title: 'Mixed content (HTTP resource on HTTPS page)',
            detail: `Loaded ${res.request().resourceType()} over HTTP`,
            url: `${parsed.origin}${parsed.pathname}`
          });
        }
        if (res.request().resourceType() === 'document' && statusCode >= 200 && statusCode < 400) {
          const headers = res.headers();
          const csp = headers['content-security-policy'] || '';
          const baseOrigin = `${parsed.origin}${parsed.pathname}`;
          if (!headers['x-content-type-options']) {
            addSecurityFinding({
              category: 'header',
              severity: 'low',
              title: 'Missing X-Content-Type-Options header',
              detail: 'Expected "nosniff" on document response',
              url: baseOrigin
            });
          }
          if (!headers['x-frame-options'] && !/frame-ancestors/i.test(csp)) {
            addSecurityFinding({
              category: 'header',
              severity: 'medium',
              title: 'Missing clickjacking protection',
              detail: 'Missing X-Frame-Options or CSP frame-ancestors',
              url: baseOrigin
            });
          }
          if (!csp) {
            addSecurityFinding({
              category: 'header',
              severity: 'low',
              title: 'Missing Content-Security-Policy header',
              detail: 'No CSP header present on document response',
              url: baseOrigin
            });
          }
          if (parsed.protocol === 'https:' && !headers['strict-transport-security']) {
            addSecurityFinding({
              category: 'header',
              severity: 'medium',
              title: 'Missing Strict-Transport-Security header',
              detail: 'HTTPS document response lacks HSTS header',
              url: baseOrigin
            });
          }
        }
      } catch {
        // Ignore non-URL responses (e.g. data:, blob:)
      }
    });

    let failedAndStopped = false;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      await waitIfPaused();

      if (isStopped || failedAndStopped) {
        stepResults.push({
          stepId: step.id,
          stepOrder: step.stepOrder ?? i + 1,
          type: step.type,
          status: 'skipped',
          durationMs: 0
        });
        continue;
      }

      const stepStart = Date.now();
      stepConsoleErrors = [];
      stepHttpErrors = [];
      stepXssDialogs = [];
      const rawVal = interpolateVariables(step.value, options.env);
      const rawUrl = interpolateVariables(step.url || step.value || options.baseUrl, options.env);
      const isSecretField = /pass|secret|token|pin/i.test(`${step.selector || ''} ${step.value || ''}`);
      let requestPayload: string | undefined;
      let responseActual: string | undefined;
      let expectedVal: string | undefined;
      if (step.type === 'input' || step.type === 'select' || step.type === 'toggle') {
        requestPayload = isSecretField && rawVal ? '•••••• (masked)' : rawVal || undefined;
      } else if (step.type === 'assert_text' || step.type === 'assertion' || step.type === 'assert_css' || step.type === 'assert_url') {
        expectedVal = rawVal || undefined;
      }
      let attempt = 0;
      let lastError: string | undefined;
      let usedSelector: string | undefined;
      let selectorType: string | undefined;
      let passed = false;
      let screenshotInfo: { path: string; file: string } | null = null;

      while (attempt <= retryCount && !passed && !isStopped) {
        attempt++;
        try {
          switch (step.type) {
            case 'navigate': {
              let targetUrl = rawUrl;
              if (targetUrl && !/^https?:\/\//i.test(targetUrl) && options.baseUrl) {
                const base = options.baseUrl.replace(/\/+$/, '');
                targetUrl = `${base}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`;
              }
              if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
                throw new Error(`Invalid navigation URL (only http/https allowed): "${targetUrl}"`);
              }
              await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
              usedSelector = targetUrl;
              break;
            }
            case 'click': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              await found.locator.click({ timeout: timeoutMs });
              break;
            }
            case 'input': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              await found.locator.fill(rawVal, { timeout: timeoutMs });
              break;
            }
            case 'select': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              await found.locator.selectOption(rawVal, { timeout: timeoutMs });
              break;
            }
            case 'toggle': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              if (rawVal.toLowerCase() === 'false' || rawVal === '0') {
                await found.locator.uncheck({ timeout: timeoutMs });
              } else {
                await found.locator.check({ timeout: timeoutMs });
              }
              break;
            }
            case 'submit': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              await found.locator.press('Enter', { timeout: timeoutMs });
              break;
            }
            case 'hover': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              await found.locator.hover({ timeout: timeoutMs });
              break;
            }
            case 'wait': {
              const ms = Math.max(0, Math.min(60000, Number(rawVal) || 1000));
              await page.waitForTimeout(ms);
              usedSelector = `${ms}ms`;
              break;
            }
            case 'keypress': {
              if (step.selector || step.target?.selectors?.primary) {
                const found = await locateWithFallback(page, step, fallbackTimeoutMs);
                usedSelector = found.resolvedSelector;
                selectorType = found.selectorType;
                await found.locator.press(rawVal || 'Enter', { timeout: timeoutMs });
              } else {
                await page.keyboard.press(rawVal || 'Enter');
                usedSelector = `keyboard.press(${rawVal || 'Enter'})`;
              }
              break;
            }
            case 'scroll': {
              if (step.selector || step.target?.selectors?.primary) {
                const found = await locateWithFallback(page, step, fallbackTimeoutMs);
                usedSelector = found.resolvedSelector;
                selectorType = found.selectorType;
                await found.locator.scrollIntoViewIfNeeded({ timeout: timeoutMs });
              } else {
                const y = Number(rawVal) || 400;
                await page.evaluate((deltaY) => window.scrollBy(0, deltaY), y);
                usedSelector = `window.scrollBy(0, ${y})`;
              }
              break;
            }
            case 'maximize_window': {
              await page.setViewportSize({ width: 1440, height: 900 });
              usedSelector = 'viewport(1440x900)';
              break;
            }
            case 'screenshot': {
              screenshotInfo = await captureShot(page, step.stepOrder ?? i + 1);
              usedSelector = 'page.screenshot()';
              break;
            }
            case 'file_upload': {
              if (!options.uploadsDir) {
                throw new Error('uploadsDir is not configured for file_upload step');
              }
              const safeFile = path.basename(rawVal || '');
              if (!safeFile) {
                throw new Error('file_upload step requires a filename inside project _uploads/');
              }
              const uploadBase = path.resolve(options.uploadsDir);
              const resolved = path.resolve(uploadBase, safeFile);
              if (!resolved.startsWith(uploadBase + path.sep) || !fs.existsSync(resolved)) {
                throw new Error(`Upload file not found in _uploads/: "${safeFile}"`);
              }
              const rawSel = step.target?.selectors?.primary || step.selector || 'input[type="file"]';
              const fileLoc = page.locator(rawSel).first();
              // Support hidden/styled <input type="file"> without visibility timeout (v1.4.0 parity)
              await fileLoc.waitFor({ state: 'attached', timeout: Math.max(2000, fallbackTimeoutMs) });
              usedSelector = rawSel;
              selectorType = step.target?.selectors?.primary ? 'primary' : 'attached';
              await fileLoc.setInputFiles(resolved, { timeout: timeoutMs });
              break;
            }
            case 'assert_visible': {
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              const visible = await found.locator.isVisible();
              if (!visible) throw new Error(`Element not visible: ${found.resolvedSelector}`);
              break;
            }
            case 'assert_text':
            case 'assertion': {
              const primarySel = (step.target?.selectors?.primary || step.selector || '').trim();
              let loc: Locator;
              let resolvedSel = primarySel;
              let selType = 'primary';
              try {
                const found = await locateWithFallback(page, step, fallbackTimeoutMs);
                loc = found.locator;
                resolvedSel = found.resolvedSelector;
                selType = found.selectorType;
              } catch (visErr) {
                // Fallback for <input type="hidden"> or attached-only elements
                if (!primarySel) throw visErr;
                const attached = page.locator(primarySel).first();
                await attached.waitFor({ state: 'attached', timeout: 2500 });
                loc = attached;
                selType = 'attached';
              }
              usedSelector = resolvedSel;
              selectorType = selType;
              const tag = await loc.evaluate((el) => el.tagName.toLowerCase());
              const actual =
                tag === 'input' || tag === 'textarea' || tag === 'select'
                  ? (await loc.inputValue({ timeout: timeoutMs })).trim()
                  : (await loc.innerText({ timeout: timeoutMs })).trim();
              responseActual = isSecretField && actual ? '•••••• (masked)' : actual.slice(0, 200);
              if (rawVal === 'non-empty') {
                if (!actual) throw new Error(`Expected non-empty value on ${resolvedSel}`);
              } else if (rawVal === 'coords') {
                // Just verify hidden latitude/longitude input exists in DOM
              } else if (rawVal && !actual.toLowerCase().includes(rawVal.toLowerCase())) {
                throw new Error(`Expected text containing "${rawVal}", got "${actual.slice(0, 120)}"`);
              }
              break;
            }
            case 'api_request': {
              const method = String(step.selector || 'GET').trim().toUpperCase();
              let targetUrl = rawUrl;
              if (targetUrl && !/^https?:\/\//i.test(targetUrl) && options.baseUrl) {
                const base = options.baseUrl.replace(/\/+$/, '');
                targetUrl = `${base}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`;
              }
              if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
                throw new Error(`Invalid api_request URL: "${targetUrl}"`);
              }
              const headers: Record<string, string> = {};
              let data: string | undefined;
              if (rawVal && method !== 'GET' && method !== 'HEAD') {
                data = rawVal;
                headers['Content-Type'] = rawVal.trim().startsWith('{')
                  ? 'application/json'
                  : 'application/x-www-form-urlencoded';
              }
              const response = await context.request.fetch(targetUrl, {
                method,
                headers,
                data,
                timeout: timeoutMs,
                failOnStatusCode: false
              });
              const status = response.status();
              const bodySnippet = (await response.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 240);
              requestPayload = `${method} ${targetUrl}${data ? ` | body: ${isSecretField ? '(masked)' : data.slice(0, 180)}` : ''}`;
              responseActual = `HTTP ${status}${bodySnippet ? ` | ${bodySnippet}` : ''}`;
              usedSelector = `${method} ${targetUrl} -> HTTP ${status}`;
              selectorType = 'api';
              if (status >= 500) {
                throw new Error(`Server error on ${method} ${targetUrl}: HTTP ${status}`);
              }
              break;
            }
            case 'assert_css': {
              if (!step.selector || rawVal.toLowerCase() === 'no_overflow') {
                const overflow = await page.evaluate(() => ({
                  scrollWidth: document.documentElement.scrollWidth,
                  clientWidth: document.documentElement.clientWidth
                }));
                usedSelector = 'document.documentElement';
                if (overflow.scrollWidth > overflow.clientWidth + 1) {
                  throw new Error(
                    `Horizontal overflow detected: scrollWidth=${overflow.scrollWidth}px > clientWidth=${overflow.clientWidth}px`
                  );
                }
                break;
              }
              const found = await locateWithFallback(page, step, fallbackTimeoutMs);
              usedSelector = found.resolvedSelector;
              selectorType = found.selectorType;
              const eqIdx = rawVal.indexOf('=');
              if (eqIdx === -1) {
                throw new Error('assert_css expects value format "property=expected" (e.g. "height=40px", "background-color=#1D7F56") or "no_overflow"');
              }
              const prop = rawVal.slice(0, eqIdx).trim();
              const expectedRaw = rawVal.slice(eqIdx + 1).trim();
              const actualVal = await found.locator.evaluate(
                (el, cssProp) => getComputedStyle(el).getPropertyValue(cssProp).trim(),
                prop
              );
              const hexToRgb = (hex: string): string | null => {
                const m = /^#([0-9a-f]{6})$/i.exec(hex);
                if (!m) return null;
                const n = parseInt(m[1], 16);
                return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
              };
              const expectedNorm = (hexToRgb(expectedRaw) || expectedRaw).toLowerCase();
              responseActual = `${prop}=${actualVal}`;
              expectedVal = `${prop}=${expectedNorm}`;
              if (actualVal.toLowerCase() !== expectedNorm) {
                throw new Error(`CSS "${prop}" mismatch on ${found.resolvedSelector}: expected "${expectedNorm}", got "${actualVal}"`);
              }
              break;
            }
            case 'assert_a11y': {
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              const axe = require('axe-core') as { source: string };
              await page.addScriptTag({ content: axe.source });
              const contextSelector = (step.selector || '').trim();
              const violations = await page.evaluate(async (sel) => {
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                const axeWin = (window as any).axe;
                const res = await axeWin.run(sel || document);
                return (res.violations || []).map(
                  (v: { id: string; impact?: string; help: string; nodes?: Array<{ target?: string[] }> }) => ({
                    id: v.id,
                    impact: v.impact || 'unknown',
                    help: v.help,
                    count: v.nodes?.length || 0,
                    targets: (v.nodes || [])
                      .slice(0, 3)
                      .map((n) => (Array.isArray(n.target) ? n.target.join(' ') : ''))
                      .filter(Boolean)
                  })
                );
              }, contextSelector);
              usedSelector = contextSelector || 'document (axe-core)';
              if (violations.length > 0) {
                const maxShown = 10;
                const lines = violations.slice(0, maxShown).map(
                  (v: { id: string; impact: string; help: string; count: number; targets: string[] }) => {
                    const targetHint = v.targets.length > 0 ? ` -> ${v.targets.join(', ')}` : '';
                    return `[${v.impact}] ${v.id} (${v.count}x): ${v.help}${targetHint}`;
                  }
                );
                if (violations.length > maxShown) {
                  lines.push(`...dan ${violations.length - maxShown} pelanggaran lainnya`);
                }
                throw new Error(`axe-core found ${violations.length} accessibility violation(s):\n${lines.join('\n')}`);
              }
              break;
            }
            case 'assert_url': {
              const current = page.url();
              if (rawVal && !current.toLowerCase().includes(rawVal.toLowerCase())) {
                throw new Error(`Expected URL containing "${rawVal}", got "${current}"`);
              }
              usedSelector = current;
              break;
            }
            default:
              throw new Error(`Unsupported step type: ${step.type}`);
          }
          if (isXssScenario && stepXssDialogs.length > 0) {
            throw new Error(`XSS executed: browser dialog triggered (${stepXssDialogs.join('; ')})`);
          }
          passed = true;
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
        }
      }

      if (passed && screenshotMode === 'all_steps' && !screenshotInfo) {
        screenshotInfo = await captureShot(page, step.stepOrder ?? i + 1);
      }
      if (!passed && (screenshotMode === 'failure_only' || screenshotMode === 'all_steps')) {
        screenshotInfo = await captureShot(page, step.stepOrder ?? i + 1);
      }

      const currentPageUrl = page.url();
      const result: StepResult = {
        stepId: step.id,
        stepOrder: step.stepOrder ?? i + 1,
        type: step.type,
        status: passed ? 'passed' : 'failed',
        durationMs: Date.now() - stepStart,
        usedSelector,
        selectorType,
        selfHealed: Boolean(passed && selectorType && selectorType !== 'primary'),
        targetUrl: currentPageUrl || undefined,
        requestPayload,
        responseActual,
        expected: expectedVal,
        attempts: attempt,
        consoleErrors: stepConsoleErrors.length > 0 ? [...stepConsoleErrors] : undefined,
        httpErrors: stepHttpErrors.length > 0 ? [...stepHttpErrors] : undefined,
        error: passed ? undefined : lastError,
        screenshotPath: screenshotInfo?.path ?? null,
        screenshotFile: screenshotInfo?.file ?? null
      };
      stepResults.push(result);
      options.onProgress?.({ runId: options.runId, stepIndex: i, totalSteps: steps.length, result });

      if (!passed && stopOnFirstFailure) {
        failedAndStopped = true;
      }
    }

    try {
      const cookies = await context.cookies();
      for (const c of cookies) {
        const domainHost = c.domain.replace(/^\./, '');
        const flagsMissing: string[] = [];
        if (!c.httpOnly) flagsMissing.push('HttpOnly');
        if (isHttpsUsed.has(domainHost) && !c.secure) flagsMissing.push('Secure');
        if (!c.sameSite || (c.sameSite === 'None' && !c.secure)) flagsMissing.push('SameSite');
        if (flagsMissing.length > 0) {
          addSecurityFinding({
            category: 'cookie',
            severity: flagsMissing.includes('Secure') ? 'medium' : 'low',
            title: `Cookie "${c.name}" missing flags`,
            detail: `Missing/weak flags: ${flagsMissing.join(', ')}`,
            url: c.domain
          });
        }
      }
    } catch {
      // Ignore cookie inspection errors
    }

    if (cfg.saveAuthSession && options.authSessionPath) {
      try {
        fs.mkdirSync(path.dirname(options.authSessionPath), { recursive: true });
        await context.storageState({ path: options.authSessionPath });
      } catch {
        // Ignore storageState write errors
      }
    }

    if (recordVideo) {
      const videoObj = page.video();
      await context.close();
      if (videoObj) {
        try {
          const vp = await videoObj.path();
          videoFile = path.basename(vp);
        } catch {
          videoFile = null;
        }
      }
    } else {
      await context.close();
    }
  } catch (fatalErr) {
    const msg = fatalErr instanceof Error ? fatalErr.message : String(fatalErr);
    if (stepResults.length === 0 && steps.length > 0) {
      stepResults.push({
        stepId: steps[0].id,
        stepOrder: steps[0].stepOrder ?? 1,
        type: steps[0].type,
        status: 'failed',
        durationMs: 0,
        error: msg
      });
    }
  } finally {
    if (browser) {
      activeBrowsers.delete(browser);
      await browser.close().catch(() => {});
    }
    activeRuns = Math.max(0, activeRuns - 1);
  }

  const finishedAt = Date.now();
  const passedCount = stepResults.filter((r) => r.status === 'passed').length;
  const failedCount = stepResults.filter((r) => r.status === 'failed').length;
  const skippedCount = stepResults.filter((r) => r.status === 'skipped').length;
  const status: RunSummary['status'] = isStopped
    ? 'stopped'
    : failedCount > 0
      ? 'failed'
      : 'passed';

  return {
    runId: options.runId,
    projectId: options.projectId,
    testCaseId: options.testCaseId,
    scenarioCode: options.scenarioCode,
    scenarioName: options.scenarioName,
    browserType,
    status,
    startedAt,
    finishedAt,
    durationMs: finishedAt - startedAt,
    passedCount,
    failedCount,
    skippedCount,
    videoFile,
    securityFindings: securityFindings.length > 0 ? securityFindings : undefined,
    stepResults
  };
}
