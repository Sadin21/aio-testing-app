import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import {
  resolveDeviceEmulationContext,
  type BrowserType,
  type ProjectSettings,
  type TestStep
} from '@aio-testing/shared';

export interface ChromeRecorderCallbacks {
  defaultUrl?: string;
  settings?: ProjectSettings;
  onStep: (step: Omit<TestStep, 'testCaseId' | 'stepOrder'>) => void;
  onDisconnected?: () => void;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildStartPageHtml(browserLabel: string, defaultUrl: string, deviceSummary: string): string {
  const safeUrl = escapeHtml(defaultUrl);
  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>AIO Recorder — Ready</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; }
  .box { max-width: 560px; width: 92%; background: #1e293b; border: 1px solid #334155; border-radius: 14px; padding: 24px; }
  .badge { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px; font-size: 11px; background: rgba(244,63,94,0.18); color: #fda4af; border: 1px solid rgba(244,63,94,0.4); margin-right: 6px; }
  .dev { display: inline-flex; padding: 4px 10px; border-radius: 999px; font-size: 11px; background: rgba(59,130,246,0.18); color: #93c5fd; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #f43f5e; }
  h1 { font-size: 18px; margin: 14px 0 6px; }
  p { font-size: 13px; color: #94a3b8; line-height: 1.5; margin-bottom: 14px; }
  form { display: flex; gap: 8px; }
  input { flex: 1; padding: 10px 12px; border-radius: 8px; border: 1px solid #334155; background: #020617; color: #f8fafc; font-family: monospace; }
  button { padding: 10px 16px; border-radius: 8px; border: none; background: #06b6d4; color: #020617; font-weight: 700; cursor: pointer; }
</style>
</head>
<body data-aio-ignore="true">
  <div class="box" data-aio-ignore="true">
    <span class="badge"><span class="dot"></span>RECORDING • ${escapeHtml(browserLabel)}</span>
    <span class="dev">${escapeHtml(deviceSummary)}</span>
    <h1>Siap merekam di ${escapeHtml(browserLabel)}</h1>
    <p>Masukkan URL target lalu tekan <strong>Mulai</strong>. Klik, input, select, dan navigasi akan tercatat otomatis ke AIO Testing App.</p>
    <form id="go-form">
      <input id="url-input" type="text" value="${safeUrl}" placeholder="https://example.com" autofocus />
      <button type="submit">Mulai</button>
    </form>
  </div>
  <script>
    const form = document.getElementById('go-form');
    const inp = document.getElementById('url-input');
    form.addEventListener('submit', function(e) {
      e.preventDefault();
      let u = (inp.value || '').trim();
      if (!u) return;
      if (!/^https?:\\/\\//i.test(u)) u = 'https://' + u;
      window.location.href = u;
    });
  </script>
</body>
</html>`;
}

// Injected DOM recorder script (runs inside target pages; ignores elements marked data-aio-ignore)
const INJECTED_RECORDER_SCRIPT = `
(() => {
  if (window.__aioRecorderInstalled) return;
  window.__aioRecorderInstalled = true;

  function buildSelectors(el) {
    if (!el || !el.tagName) return {};
    const tag = el.tagName.toLowerCase();
    const id = el.id ? '#' + CSS.escape(el.id) : '';
    const testId = el.getAttribute && (el.getAttribute('data-testid') || el.getAttribute('data-test'));
    const name = el.getAttribute && el.getAttribute('name');
    const aria = el.getAttribute && el.getAttribute('aria-label');
    const placeholder = el.getAttribute && el.getAttribute('placeholder');

    let primary = '';
    if (testId) primary = '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
    else if (id) primary = id;
    else if (name) primary = tag + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
    else if (placeholder) primary = tag + '[placeholder="' + placeholder.replace(/"/g, '\\\\"') + '"]';

    const cssParts = [];
    let cur = el;
    for (let i = 0; i < 4 && cur && cur.nodeType === 1; i++) {
      let part = cur.tagName.toLowerCase();
      if (cur.id) { cssParts.unshift('#' + CSS.escape(cur.id)); break; }
      const parent = cur.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter(c => c.tagName === cur.tagName);
        if (siblings.length > 1) part += ':nth-of-type(' + (siblings.indexOf(cur) + 1) + ')';
      }
      cssParts.unshift(part);
      cur = parent;
    }
    const css = cssParts.join(' > ');
    const ariaSel = aria ? '[aria-label="' + aria.replace(/"/g, '\\\\"') + '"]' : undefined;
    return { primary: primary || css, aria: ariaSel, css };
  }

  function emit(evt) {
    if (typeof window.__aioEmitStep === 'function') {
      window.__aioEmitStep(evt);
    }
  }

  // Floating Stop Recording Toolbar (ignored by DOM recorder)
  function mountFloatingToolbar() {
    if (document.getElementById('__aio_floating_bar') || !document.body) return;
    const bar = document.createElement('div');
    bar.id = '__aio_floating_bar';
    bar.setAttribute('data-aio-ignore', 'true');
    bar.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:999px;background:#0f172a;color:#f8fafc;border:1px solid #f43f5e;font:600 12px system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,0.45);';
    bar.innerHTML = '<span style="width:8px;height:8px;border-radius:50%;background:#f43f5e;display:inline-block;"></span><span>AIO Recording</span>';
    const btn = document.createElement('button');
    btn.textContent = 'Stop';
    btn.setAttribute('data-aio-ignore', 'true');
    btn.style.cssText = 'background:#ef4444;color:#fff;border:none;border-radius:999px;padding:4px 10px;font-weight:700;cursor:pointer;font-size:11px;';
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      emit({ type: '__stop_recording__' });
      bar.remove();
    };
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountFloatingToolbar);
  } else {
    mountFloatingToolbar();
  }

  document.addEventListener('click', (e) => {
    const el = e.target;
    if (!el || el.closest('[data-aio-ignore="true"]')) return;
    const selectors = buildSelectors(el);
    emit({
      type: 'click',
      selector: selectors.primary || selectors.css,
      target: {
        tagName: el.tagName ? el.tagName.toLowerCase() : undefined,
        text: (el.innerText || '').trim().slice(0, 80),
        selectors,
        attributes: {
          name: el.getAttribute && el.getAttribute('name') || '',
          placeholder: el.getAttribute && el.getAttribute('placeholder') || ''
        }
      }
    });
  }, true);

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || el.closest('[data-aio-ignore="true"]')) return;
    const tag = (el.tagName || '').toLowerCase();
    const selectors = buildSelectors(el);
    if (tag === 'select') {
      emit({ type: 'select', selector: selectors.primary || selectors.css, value: el.value, target: { tagName: tag, selectors } });
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      emit({ type: 'toggle', selector: selectors.primary || selectors.css, value: String(Boolean(el.checked)), target: { tagName: tag, selectors } });
    } else if (tag === 'input' || tag === 'textarea') {
      emit({ type: 'input', selector: selectors.primary || selectors.css, value: el.value || '', target: { tagName: tag, selectors } });
    }
  }, true);
})();
`;

export class ChromeRecorder {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private isStopping = false;

  public isActive(): boolean {
    return this.browser !== null && this.browser.isConnected();
  }

  public async start(browserType: BrowserType = 'chromium', callbacks: ChromeRecorderCallbacks): Promise<void> {
    await this.stop();
    this.isStopping = false;

    const launcher = browserType === 'firefox' ? firefox : browserType === 'webkit' ? webkit : chromium;
    const deviceCtx = resolveDeviceEmulationContext(callbacks.settings);

    try {
      this.browser = await launcher.launch({ headless: false });
      this.context = await this.browser.newContext({
        viewport: deviceCtx.viewport,
        deviceScaleFactor: deviceCtx.deviceScaleFactor,
        isMobile: deviceCtx.isMobile,
        hasTouch: deviceCtx.hasTouch,
        userAgent: deviceCtx.userAgent,
        locale: deviceCtx.locale,
        timezoneId: deviceCtx.timezoneId,
        ignoreHTTPSErrors: deviceCtx.ignoreHTTPSErrors
      });

      await this.context.exposeBinding('__aioEmitStep', (_source, payload: Record<string, unknown>) => {
        if (!payload || typeof payload.type !== 'string') return;
        callbacks.onStep({
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          type: payload.type as TestStep['type'],
          selector: typeof payload.selector === 'string' ? payload.selector : undefined,
          value: typeof payload.value === 'string' ? payload.value : undefined,
          target: payload.target as TestStep['target']
        });
      });
      await this.context.addInitScript(INJECTED_RECORDER_SCRIPT);

      const attachPageListeners = (page: Page) => {
        let lastUrl = '';
        page.on('framenavigated', (frame) => {
          if (frame !== page.mainFrame()) return;
          const url = frame.url();
          if (!url || url.startsWith('about:') || url.startsWith('data:') || url.startsWith('chrome://') || url === lastUrl) {
            return;
          }
          if (!lastUrl) {
            callbacks.onStep({
              id: `st_${Date.now()}_nav`,
              type: 'navigate',
              url,
              value: url,
              description: `Navigate to ${url}`
            });
          }
          lastUrl = url;
        });

        page.on('close', () => {
          if (this.context && this.context.pages().length === 0 && !this.isStopping) {
            void this.stop();
            callbacks.onDisconnected?.();
          }
        });
      };

      this.context.on('page', attachPageListeners);
      const page = await this.context.newPage();
      attachPageListeners(page);

      const label = browserType === 'firefox' ? 'Firefox' : browserType === 'webkit' ? 'WebKit' : 'Chrome';
      const devSummary = `${deviceCtx.profile.shortLabel} (${deviceCtx.viewport.width}×${deviceCtx.viewport.height})`;
      const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(
        buildStartPageHtml(label, callbacks.defaultUrl || 'https://example.com', devSummary)
      )}`;
      await page.goto(dataUrl);
    } catch (err) {
      await this.stop().catch(() => {});
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Executable doesn') || msg.includes('playwright install')) {
        throw new Error(
          `Playwright browser "${browserType}" belum terinstal. Jalankan: npx playwright install ${browserType}`
        );
      }
      throw err;
    }
  }

  public async captureScreenshot(): Promise<{ success: boolean; dataUrl?: string; error?: string }> {
    if (!this.context || !this.isActive()) {
      return { success: false, error: 'Recorder browser tidak aktif.' };
    }
    const pages = this.context.pages().filter((p) => !p.isClosed());
    if (pages.length === 0) {
      return { success: false, error: 'Tidak ada tab recorder yang aktif.' };
    }
    const buf = await pages[pages.length - 1].screenshot({ type: 'jpeg', quality: 80 });
    return { success: true, dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}` };
  }

  public async stop(): Promise<void> {
    this.isStopping = true;
    if (this.context) {
      await this.context.close().catch(() => {});
      this.context = null;
    }
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }
}
