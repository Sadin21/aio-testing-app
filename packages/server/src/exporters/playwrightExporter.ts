import type { Project, TestCase, TestStep } from '@aio-testing/shared';

function esc(raw: string | undefined): string {
  return JSON.stringify(String(raw ?? ''));
}

function stepToPlaywrightLine(st: TestStep, fallbackUrl: string): string {
  const sel = st.selector || st.target?.selectors?.primary || '';
  switch (st.type) {
    case 'navigate':
      return `  await page.goto(${esc(st.url || st.value || fallbackUrl)});`;
    case 'click':
      return `  await page.locator(${esc(sel)}).click();`;
    case 'input':
      return `  await page.locator(${esc(sel)}).fill(${esc(st.value || '')});`;
    case 'select':
      return `  await page.locator(${esc(sel)}).selectOption(${esc(st.value || '')});`;
    case 'toggle':
      return st.value === 'false'
        ? `  await page.locator(${esc(sel)}).uncheck();`
        : `  await page.locator(${esc(sel)}).check();`;
    case 'submit':
    case 'keypress':
      return sel
        ? `  await page.locator(${esc(sel)}).press(${esc(st.value || 'Enter')});`
        : `  await page.keyboard.press(${esc(st.value || 'Enter')});`;
    case 'hover':
      return `  await page.locator(${esc(sel)}).hover();`;
    case 'wait':
      return `  await page.waitForTimeout(${Math.max(0, Number(st.value) || 1000)});`;
    case 'scroll':
      return sel
        ? `  await page.locator(${esc(sel)}).scrollIntoViewIfNeeded();`
        : `  await page.evaluate(() => window.scrollBy(0, ${Number(st.value) || 400}));`;
    case 'screenshot':
      return `  await page.screenshot({ path: 'screenshot-${st.stepOrder}.png' });`;
    case 'maximize_window':
      return `  await page.setViewportSize({ width: 1440, height: 900 });`;
    case 'assert_visible':
      return `  await expect(page.locator(${esc(sel)})).toBeVisible();`;
    case 'assert_text':
    case 'assertion':
      return `  await expect(page.locator(${esc(sel)})).toContainText(${esc(st.value || '')});`;
    case 'assert_url':
      return `  await expect(page).toHaveURL(new RegExp(${esc(st.value || '')}));`;
    default:
      return `  // TODO: unsupported step type "${st.type}"`;
  }
}

export interface ExportedFile {
  relativePath: string;
  content: string;
}

export function generatePlaywrightProjectFiles(project: Project): ExportedFile[] {
  const files: ExportedFile[] = [
    {
      relativePath: 'package.json',
      content: JSON.stringify(
        {
          name: project.name.toLowerCase().replace(/[^a-z0-9-]+/g, '-'),
          version: project.version || '1.0.0',
          scripts: { test: 'playwright test' },
          devDependencies: { '@playwright/test': '^1.52.0' }
        },
        null,
        2
      )
    },
    {
      relativePath: 'playwright.config.ts',
      content: `import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  timeout: ${project.settings.defaultTimeoutMs ?? 30000},
  retries: ${project.settings.retryCount ?? 1},
  use: {
    baseURL: ${esc(project.baseUrl)},
    headless: ${Boolean(project.settings.headless)},
    screenshot: '${project.settings.screenshotMode === 'all_steps' ? 'on' : project.settings.screenshotMode === 'none' ? 'off' : 'only-on-failure'}',
    video: '${project.settings.recordVideo ? 'on' : 'off'}'
  }
});
`
    }
  ];

  const sanitizeFile = (code: string) =>
    code.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'scenario';

  for (const tc of project.testCases || []) {
    if (tc.platform === 'api') continue;
    const lines = [
      `import { test, expect } from '@playwright/test';`,
      ``,
      `test(${esc(`[${tc.scenarioCode}] ${tc.name}`)}, async ({ page }) => {`,
      ...(tc.steps || []).map((st: TestStep) => stepToPlaywrightLine(st, tc.baseUrl || project.baseUrl)),
      `});`,
      ``
    ];
    files.push({
      relativePath: `tests/${sanitizeFile(tc.scenarioCode)}.spec.ts`,
      content: lines.join('\n')
    });
  }

  return files;
}
