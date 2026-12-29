import type { Project } from '@aio-testing/shared';

function csvEsc(v: unknown): string {
  return `"${String(v ?? '').replace(/"/g, '""')}"`;
}

function xmlEsc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function tsvEsc(v: unknown): string {
  return String(v ?? '').replace(/[\t\r\n]+/g, ' ');
}

export function exportTestRailCsv(project: Project): string {
  const header = [
    'Title',
    'Section',
    'Type',
    'Priority',
    'Preconditions',
    'Steps',
    'Expected Result',
    'References'
  ].join(',');

  const rows = (project.testCases || []).map((tc) => {
    const stepsText = (tc.steps || [])
      .map((s) => `${s.stepOrder}. [${s.type}] ${s.description || s.url || s.selector || ''} ${s.value ? `=> ${s.value}` : ''}`.trim())
      .join('\n');
    return [
      `${tc.scenarioCode}: ${tc.name}`,
      tc.module || 'General',
      tc.testType || 'positive',
      tc.priority || 'high',
      tc.preCondition || '',
      stepsText,
      tc.expectedResult || '',
      tc.scenarioCode
    ]
      .map(csvEsc)
      .join(',');
  });

  return '\uFEFF' + [header, ...rows].join('\r\n');
}

export function exportTestRailXml(project: Project): string {
  const sections = new Map<string, typeof project.testCases>();
  for (const tc of project.testCases || []) {
    const sec = tc.module || 'General';
    const list = sections.get(sec) || [];
    list.push(tc);
    sections.set(sec, list);
  }

  const sectionXml = Array.from(sections.entries())
    .map(([name, cases]) => {
      const casesXml = cases
        .map((tc) => {
          const stepsXml = (tc.steps || [])
            .map(
              (s) => `          <step>
            <index>${s.stepOrder}</index>
            <content>${xmlEsc(`[${s.type}] ${s.description || s.url || s.selector || ''}`)}</content>
            <expected>${xmlEsc(s.expectedStepResult || s.value || '')}</expected>
          </step>`
            )
            .join('\n');
          return `      <case>
        <title>${xmlEsc(`${tc.scenarioCode}: ${tc.name}`)}</title>
        <type>${xmlEsc(tc.testType)}</type>
        <priority>${xmlEsc(tc.priority)}</priority>
        <custom>
          <preconds>${xmlEsc(tc.preCondition || '')}</preconds>
          <expected>${xmlEsc(tc.expectedResult || '')}</expected>
          <steps_separated>
${stepsXml}
          </steps_separated>
        </custom>
      </case>`;
        })
        .join('\n');

      return `    <section>
      <name>${xmlEsc(name)}</name>
      <cases>
${casesXml}
      </cases>
    </section>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<suite>
  <name>${xmlEsc(project.name)}</name>
  <description>${xmlEsc(project.description || '')}</description>
  <sections>
${sectionXml}
  </sections>
</suite>`;
}

export function exportTsv(project: Project): string {
  const header = ['ScenarioCode', 'Module', 'Name', 'Platform', 'Type', 'Priority', 'LastStatus', 'StepsCount'].join('\t');
  const rows = (project.testCases || []).map((tc) =>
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
      .map(tsvEsc)
      .join('\t')
  );
  return [header, ...rows].join('\n');
}

export function exportMarkdownMatrix(project: Project): string {
  const testCases = project.testCases || [];
  const history = project.runHistory || [];
  const total = testCases.length;
  const passed = testCases.filter((t) => t.lastRunStatus === 'passed').length;
  const failed = testCases.filter((t) => t.lastRunStatus === 'failed').length;
  const blocked = testCases.filter((t) => t.lastRunStatus === 'blocked').length;
  const outOfScope = testCases.filter((t) => t.lastRunStatus === 'out_of_scope').length;
  const inScopeTotal = total - outOfScope;
  const passRate = inScopeTotal > 0 ? Math.round((passed / inScopeTotal) * 100) : 0;

  const escCell = (val: unknown): string => String(val ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  const formatStatus = (status: string): string =>
    status === 'out_of_scope' ? 'OUT OF SCOPE' : status.toUpperCase();

  const lines = [
    `# QA Matrix & Defect Report — ${project.name}`,
    '',
    `- **Base URL:** ${project.baseUrl}`,
    `- **Total Test Cases:** ${total} (In-Scope: ${inScopeTotal}, Out of Scope: ${outOfScope})`,
    `- **Pass Rate (In-Scope):** ${passRate}% (${passed}/${inScopeTotal})`,
    `- **Passed:** ${passed} | **Failed:** ${failed} | **Blocked:** ${blocked} | **Out of Scope:** ${outOfScope}`,
    '',
    '| Code | Module | Category | Scenario | Platform | Priority | Steps | Status |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |'
  ];

  for (const tc of testCases) {
    const category = tc.meta && typeof tc.meta.category === 'string' ? tc.meta.category : '-';
    lines.push(
      `| ${escCell(tc.scenarioCode)} | ${escCell(tc.module)} | ${escCell(category)} | ${escCell(tc.name)} | ${escCell(tc.platform)} | ${escCell(tc.priority)} | ${tc.steps?.length || 0} | ${formatStatus(tc.lastRunStatus)} |`
    );
  }

  const defects = testCases.filter((t) => t.lastRunStatus === 'failed' || t.lastRunStatus === 'blocked');
  if (defects.length > 0) {
    lines.push('', '## Defect Summary', '');
    for (const tc of defects) {
      const latestRun = history.find((r) => r.testCaseId === tc.id);
      const failedStep = latestRun?.stepResults?.find((s) => s.status === 'failed');
      const shotFile = failedStep?.screenshotFile || latestRun?.stepResults?.find((s) => s.screenshotFile)?.screenshotFile;
      lines.push(`### ${tc.scenarioCode} — ${tc.name} (${formatStatus(tc.lastRunStatus)})`);
      if (failedStep) {
        lines.push(`- **Failed Step:** #${failedStep.stepOrder} (\`${failedStep.type}\`)`);
        if (failedStep.targetUrl) lines.push(`- **URL:** ${failedStep.targetUrl}`);
        if (failedStep.expected) lines.push(`- **Expected:** ${failedStep.expected}`);
        if (failedStep.responseActual) lines.push(`- **Actual:** ${failedStep.responseActual}`);
        if (failedStep.error) lines.push(`- **Error:**\n\`\`\`text\n${failedStep.error.trim()}\n\`\`\``);
      } else {
        if (tc.expectedResult) lines.push(`- **Expected:** ${tc.expectedResult}`);
        if (tc.actualResult) lines.push(`- **Actual:** ${tc.actualResult}`);
      }
      if (tc.meta && typeof tc.meta.bugNote === 'string' && tc.meta.bugNote.trim()) {
        lines.push(`- **Bug Note:** ${tc.meta.bugNote.trim()}`);
      }
      if (shotFile) {
        lines.push(
          `- **Screenshot:** \`${shotFile}\` ([Lihat Bukti](/api/artifacts/${encodeURIComponent(project.id)}/screenshots/${encodeURIComponent(shotFile)}))`
        );
      }
      lines.push('');
    }
  }

  const securityRuns = testCases
    .map((tc) => ({ tc, run: history.find((r) => r.testCaseId === tc.id && (r.securityFindings?.length || 0) > 0) }))
    .filter((x) => Boolean(x.run));
  if (securityRuns.length > 0) {
    lines.push('', '## Security Findings (Passive & XSS)', '');
    for (const { tc, run } of securityRuns) {
      lines.push(`### ${tc.scenarioCode} — ${tc.name}`);
      for (const f of run!.securityFindings || []) {
        lines.push(`- **[${f.severity.toUpperCase()}]** \`${f.category}\` — ${f.title}: ${f.detail}${f.url ? ` (\`${f.url}\`)` : ''}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd();
}

export type CiProvider = 'github' | 'gitlab' | 'jenkins' | 'bitbucket';

export function exportCiConfig(project: Project, provider: CiProvider): { filename: string; content: string } {
  const safeName = project.name.toLowerCase().replace(/[^a-z0-9_-]+/g, '-') || 'aio-tests';

  switch (provider) {
    case 'gitlab':
      return {
        filename: '.gitlab-ci.yml',
        content: `stages:
  - e2e

aio_testing_${safeName}:
  stage: e2e
  image: mcr.microsoft.com/playwright:v1.52.0-noble
  script:
    - npm ci
    - npx playwright test
  artifacts:
    when: always
    paths:
      - playwright-report/
`
      };
    case 'jenkins':
      return {
        filename: 'Jenkinsfile',
        content: `pipeline {
  agent {
    docker { image 'mcr.microsoft.com/playwright:v1.52.0-noble' }
  }
  stages {
    stage('Trigger AIO Testing App') {
      steps {
        sh '''
          curl -f -X POST "$AIO_SERVER_URL/api/webhooks/ci/trigger" \\
            -H "Content-Type: application/json" \\
            -H "X-Webhook-Secret: $CI_WEBHOOK_SECRET" \\
            -d '{"projectId":"${project.id}"}'
        '''
      }
    }
  }
}
`
      };
    case 'bitbucket':
      return {
        filename: 'bitbucket-pipelines.yml',
        content: `image: mcr.microsoft.com/playwright:v1.52.0-noble

pipelines:
  default:
    - step:
        name: Run AIO Testing Suite (${project.name})
        script:
          - |
            curl -f -X POST "$AIO_SERVER_URL/api/webhooks/ci/trigger" \\
              -H "Content-Type: application/json" \\
              -H "X-Webhook-Secret: $CI_WEBHOOK_SECRET" \\
              -d '{"projectId":"${project.id}"}'
`
      };
    case 'github':
    default:
      return {
        filename: `aio-testing-${safeName}.yml`,
        content: `name: AIO Testing — ${project.name}

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  run-e2e:
    runs-on: ubuntu-latest
    steps:
      - name: Trigger AIO Testing App Webhook
        run: |
          curl -f -X POST "\${{ secrets.AIO_SERVER_URL }}/api/webhooks/ci/trigger" \\
            -H "Content-Type: application/json" \\
            -H "X-Webhook-Secret: \${{ secrets.CI_WEBHOOK_SECRET }}" \\
            -d '{"projectId":"${project.id}"}'
`
      };
  }
}
