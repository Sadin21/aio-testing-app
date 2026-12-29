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
  const executedHistory = history.filter((r) => r.status !== 'out_of_scope');
  const totalRuns = executedHistory.length;
  const passedRuns = executedHistory.filter((r) => r.status === 'passed').length;
  const failedRuns = executedHistory.filter((r) => r.status === 'failed').length;
  const stoppedRuns = executedHistory.filter((r) => r.status === 'stopped').length;
  const oosRuns = history.filter((r) => r.status === 'out_of_scope').length;
  const totalSecFindings = history.reduce((sum, r) => sum + (r.securityFindings?.length || 0), 0);
  const passRate = totalRuns > 0 ? Math.round((passedRuns / totalRuns) * 100) : 0;

  // Inline SVG stacked status bar + duration chart (zero external deps)
  const barW = 420;
  const passW = totalRuns > 0 ? (passedRuns / totalRuns) * barW : 0;
  const failW = totalRuns > 0 ? (failedRuns / totalRuns) * barW : 0;
  const stopW = totalRuns > 0 ? (stoppedRuns / totalRuns) * barW : 0;
  const statusSvg = `
    <svg width="${barW}" height="34" viewBox="0 0 ${barW} 34" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Status Distribution">
      <rect x="0" y="6" width="${barW}" height="22" rx="6" fill="#e2e8f0"/>
      <rect x="0" y="6" width="${passW}" height="22" fill="#10b981"/>
      <rect x="${passW}" y="6" width="${failW}" height="22" fill="#ef4444"/>
      <rect x="${passW + failW}" y="6" width="${stopW}" height="22" fill="#f59e0b"/>
      <text x="10" y="21" font-size="11" font-family="system-ui, sans-serif" font-weight="700" fill="#0f172a">
        Pass Rate: ${passRate}% (${passedRuns}/${totalRuns})
      </text>
    </svg>`;

  const recent = history.slice(0, 10).reverse();
  const maxDur = Math.max(1, ...recent.map((r) => r.durationMs));
  const durBars = recent
    .map((r, idx) => {
      const h = Math.max(4, Math.round((r.durationMs / maxDur) * 60));
      const x = idx * 38 + 6;
      const y = 72 - h;
      const fill = r.status === 'passed' ? '#10b981' : r.status === 'failed' ? '#ef4444' : r.status === 'out_of_scope' ? '#64748b' : '#f59e0b';
      return `<rect x="${x}" y="${y}" width="26" height="${h}" rx="3" fill="${fill}"><title>${escHtml(r.scenarioCode)}: ${r.durationMs}ms</title></rect>`;
    })
    .join('');
  const durationSvg =
    recent.length > 0
      ? `<svg width="${Math.max(200, recent.length * 38 + 12)}" height="84" viewBox="0 0 ${Math.max(200, recent.length * 38 + 12)} 84" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Recent Run Durations">
          ${durBars}
          <text x="6" y="82" font-size="10" font-family="system-ui, sans-serif" fill="#64748b">Durasi ${recent.length} run terakhir (max ${maxDur}ms)</text>
        </svg>`
      : '';

  const runRows = history
    .map((r) => {
      const failedStep = (r.stepResults || []).find((s) => s.status === 'failed');
      const failedMeta = failedStep
        ? [
            failedStep.targetUrl ? `URL: ${escHtml(failedStep.targetUrl)}` : '',
            failedStep.expected ? `Expected: ${escHtml(failedStep.expected)}` : '',
            failedStep.responseActual ? `Actual: ${escHtml(failedStep.responseActual)}` : '',
            failedStep.requestPayload ? `Payload: ${escHtml(failedStep.requestPayload)}` : ''
          ]
            .filter(Boolean)
            .join(' · ')
        : '';
      const failedInfo = failedStep
        ? `<div style="font-size:11px;color:#b91c1c;margin-top:2px;">Failed at Step #${failedStep.stepOrder} (${escHtml(failedStep.type)})</div>${failedMeta ? `<div style="font-size:10px;color:#475569;margin-top:2px;">${failedMeta}</div>` : ''}`
        : '';
      const shotFile = failedStep?.screenshotFile || (r.stepResults || []).find((s) => s.screenshotFile)?.screenshotFile;
      const shotHtml = shotFile
        ? `<div style="margin-top:4px;"><a href="/api/artifacts/${encodeURIComponent(project.id)}/screenshots/${encodeURIComponent(shotFile)}" target="_blank" style="font-size:11px;">Screenshot (${escHtml(shotFile)})</a></div>`
        : '';
      const secCount = r.securityFindings?.length || 0;
      const secHtml = secCount > 0
        ? `<div style="margin-top:4px;font-size:10px;color:#b45309;">Security warnings (${secCount}): ${escHtml(
            r.securityFindings!
              .slice(0, 3)
              .map((f) => `[${f.severity}] ${f.title}`)
              .join(' · ')
          )}${secCount > 3 ? ` · +${secCount - 3} lainnya` : ''}</div>`
        : '';
      return `
      <tr>
        <td>${escHtml(r.scenarioCode)}</td>
        <td>${escHtml(r.scenarioName)}${failedInfo}${shotHtml}${secHtml}</td>
        <td>${escHtml(r.browserType)}</td>
        <td class="status ${escHtml(r.status)}">${escHtml(r.status === 'out_of_scope' ? 'OUT OF SCOPE' : r.status.toUpperCase())}</td>
        <td>${r.passedCount} / ${r.failedCount} / ${r.skippedCount}</td>
        <td>${r.durationMs} ms</td>
        <td>${escHtml(new Date(r.startedAt).toISOString())}</td>
      </tr>`;
    })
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
  .status.out_of_scope { color: #64748b; font-weight: 700; }
  @media print { .no-print { display: none; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:12px;">
    <button onclick="window.print()">Print / Save as PDF</button>
  </div>
  <h1>Laporan Pengujian — ${escHtml(project.name)}</h1>
  <div class="meta">Base URL: ${escHtml(project.baseUrl)} · Dibuat: ${escHtml(new Date().toISOString())} · Total Test Cases: ${project.testCases.length}${oosRuns > 0 ? ` · Out of Scope: ${oosRuns}` : ''}</div>
  <div class="cards">
    <div class="card">Total Runs<strong>${totalRuns}</strong></div>
    <div class="card">Passed<strong>${passedRuns}</strong></div>
    <div class="card">Failed<strong>${failedRuns}</strong></div>
    <div class="card">Pass Rate<strong>${passRate}%</strong></div>${totalSecFindings > 0 ? `\n    <div class="card">Security Warnings<strong>${totalSecFindings}</strong></div>` : ''}
  </div>
  <div style="display:flex; flex-wrap:wrap; gap:20px; align-items:center; margin-bottom:18px; padding:12px; border:1px solid #e2e8f0; border-radius:8px; background:#f8fafc;">
    <div>${statusSvg}</div>
    <div>${durationSvg}</div>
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
