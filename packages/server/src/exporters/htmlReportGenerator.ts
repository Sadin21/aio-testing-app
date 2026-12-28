import type { Project, RunSummary } from '@aio-testing/shared';

function escHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateProjectHtmlReport(project: Project): string {
  const history: RunSummary[] = project.runHistory || [];
  const totalRuns = history.length;
  const passedRuns = history.filter((r) => r.status === 'passed').length;
  const failedRuns = history.filter((r) => r.status === 'failed').length;

  const runRows = history
    .map(
      (r) => `
      <tr>
        <td>${escHtml(r.scenarioCode)}</td>
        <td>${escHtml(r.scenarioName)}</td>
        <td>${escHtml(r.browserType)}</td>
        <td class="status ${escHtml(r.status)}">${escHtml(r.status.toUpperCase())}</td>
        <td>${r.passedCount} / ${r.failedCount} / ${r.skippedCount}</td>
        <td>${r.durationMs} ms</td>
        <td>${escHtml(new Date(r.startedAt).toISOString())}</td>
      </tr>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Test Report — ${escHtml(project.name)}</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, sans-serif; margin: 24px; color: #0f172a; background: #fff; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  .meta { color: #475569; font-size: 13px; margin-bottom: 18px; }
  .cards { display: flex; gap: 12px; margin-bottom: 18px; }
  .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px 16px; min-width: 120px; }
  .card strong { display: block; font-size: 20px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
  th { background: #f8fafc; }
  .status.passed { color: #059669; font-weight: 700; }
  .status.failed { color: #dc2626; font-weight: 700; }
  .status.stopped { color: #d97706; font-weight: 700; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:12px;">
    <button onclick="window.print()">Print / Save as PDF</button>
  </div>
  <h1>Laporan Pengujian — ${escHtml(project.name)}</h1>
  <div class="meta">Base URL: ${escHtml(project.baseUrl)} · Dibuat: ${escHtml(new Date().toISOString())} · Total Test Cases: ${project.testCases.length}</div>
  <div class="cards">
    <div class="card">Total Runs<strong>${totalRuns}</strong></div>
    <div class="card">Passed<strong>${passedRuns}</strong></div>
    <div class="card">Failed<strong>${failedRuns}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Code</th>
        <th>Scenario</th>
        <th>Browser</th>
        <th>Status</th>
        <th>Pass / Fail / Skip</th>
        <th>Durasi</th>
        <th>Waktu</th>
      </tr>
    </thead>
    <tbody>
      ${runRows || '<tr><td colspan="7">Belum ada riwayat eksekusi.</td></tr>'}
    </tbody>
  </table>
</body>
</html>`;
}
