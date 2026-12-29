import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import type { Project, StepType, TestCase, TestStep } from '@aio-testing/shared';

const VALID_STEP_TYPES = new Set<string>([
  'navigate',
  'click',
  'input',
  'select',
  'toggle',
  'submit',
  'hover',
  'wait',
  'keypress',
  'assert_visible',
  'assert_text',
  'assert_css',
  'assert_a11y',
  'assertion',
  'assert_url',
  'scroll',
  'screenshot',
  'maximize_window',
  'call_scenario'
]);

export async function exportProjectToXlsx(project: Project): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'aio-testing-app';
  workbook.created = new Date();

  const tcSheet = workbook.addWorksheet('Test Cases');
  tcSheet.columns = [
    { header: 'ScenarioCode', key: 'scenarioCode', width: 16 },
    { header: 'Module', key: 'module', width: 18 },
    { header: 'Name', key: 'name', width: 34 },
    { header: 'Platform', key: 'platform', width: 10 },
    { header: 'Type', key: 'testType', width: 12 },
    { header: 'Priority', key: 'priority', width: 12 },
    { header: 'LastStatus', key: 'lastRunStatus', width: 12 },
    { header: 'BaseURL', key: 'baseUrl', width: 30 },
    { header: 'PreCondition', key: 'preCondition', width: 26 },
    { header: 'ExpectedResult', key: 'expectedResult', width: 28 },
    { header: 'StepsCount', key: 'stepsCount', width: 12 },
    { header: 'Geolocation', key: 'geolocation', width: 14 }
  ];
  tcSheet.getRow(1).font = { bold: true };
  tcSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' }
  };
  tcSheet.getRow(1).font = { bold: true, color: { argb: 'FFF1F5F9' } };

  const stepSheet = workbook.addWorksheet('Steps');
  stepSheet.columns = [
    { header: 'ScenarioCode', key: 'scenarioCode', width: 16 },
    { header: 'StepOrder', key: 'stepOrder', width: 10 },
    { header: 'Type', key: 'type', width: 18 },
    { header: 'Selector', key: 'selector', width: 36 },
    { header: 'URL', key: 'url', width: 32 },
    { header: 'Value', key: 'value', width: 24 },
    { header: 'Description', key: 'description', width: 30 },
    { header: 'ExpectedStepResult', key: 'expectedStepResult', width: 28 },
    { header: 'ExploratoryStatus', key: 'exploratoryStatus', width: 16 }
  ];
  stepSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' }
  };
  stepSheet.getRow(1).font = { bold: true, color: { argb: 'FFF1F5F9' } };

  for (const tc of project.testCases || []) {
    tcSheet.addRow({
      scenarioCode: tc.scenarioCode,
      module: tc.module,
      name: tc.name,
      platform: tc.platform,
      testType: tc.testType,
      priority: tc.priority,
      lastRunStatus: tc.lastRunStatus,
      baseUrl: tc.baseUrl || project.baseUrl,
      preCondition: tc.preCondition || '',
      expectedResult: tc.expectedResult || '',
      stepsCount: tc.steps?.length || 0,
      geolocation:
        tc.meta?.geolocation === 'allow' || tc.meta?.geolocation === 'deny'
          ? String(tc.meta.geolocation)
          : ''
    });

    for (const st of tc.steps || []) {
      stepSheet.addRow({
        scenarioCode: tc.scenarioCode,
        stepOrder: st.stepOrder,
        type: st.type,
        selector: st.selector || '',
        url: st.url || '',
        value: st.value || '',
        description: st.description || '',
        expectedStepResult: st.expectedStepResult || '',
        exploratoryStatus: st.exploratoryStatus || ''
      });
    }
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

function cellText(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && 'text' in val) return String(val.text ?? '').trim();
  return String(val).trim();
}

export async function importTestCasesFromXlsx(
  buffer: Buffer,
  projectId: string,
  defaultBaseUrl: string
): Promise<TestCase[]> {
  const workbook = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await workbook.xlsx.load(buffer as any);

  const tcSheet = workbook.getWorksheet('Test Cases') || workbook.worksheets[0];
  if (!tcSheet) return [];

  const headerMap = new Map<string, number>();
  tcSheet.getRow(1).eachCell((cell, colNumber) => {
    headerMap.set(cellText(cell.value).toLowerCase(), colNumber);
  });
  const col = (name: string) => headerMap.get(name.toLowerCase());

  const now = Date.now();
  const byCode = new Map<string, TestCase>();
  const imported: TestCase[] = [];

  tcSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const scenarioCode = cellText(row.getCell(col('scenariocode') || 1).value);
    const name = cellText(row.getCell(col('name') || 3).value);
    if (!name && !scenarioCode) return;

    const code = scenarioCode || `IMP-${String(rowNumber - 1).padStart(3, '0')}`;
    const platformRaw = cellText(row.getCell(col('platform') || 4).value).toLowerCase();
    const typeRaw = cellText(row.getCell(col('type') || 5).value).toLowerCase();
    const priorityRaw = cellText(row.getCell(col('priority') || 6).value).toLowerCase();

    const geoRaw = col('geolocation') ? cellText(row.getCell(col('geolocation')!).value).toLowerCase() : '';
    const geoOverride =
      geoRaw === 'allow' || geoRaw === 'on' || geoRaw === 'yes' || geoRaw === 'true'
        ? 'allow'
        : geoRaw === 'deny' || geoRaw === 'off' || geoRaw === 'no' || geoRaw === 'false'
          ? 'deny'
          : undefined;

    const tc: TestCase = {
      id: `tc_${crypto.randomUUID().slice(0, 8)}`,
      projectId,
      module: cellText(row.getCell(col('module') || 2).value) || 'Imported',
      scenarioCode: code,
      name: name || code,
      platform: platformRaw === 'api' ? 'api' : 'web',
      testType: typeRaw === 'negative' || typeRaw === 'edge' ? typeRaw : 'positive',
      priority:
        priorityRaw === 'low' || priorityRaw === 'medium' || priorityRaw === 'critical'
          ? priorityRaw
          : 'high',
      baseUrl: cellText(row.getCell(col('baseurl') || 8).value) || defaultBaseUrl,
      preCondition: cellText(row.getCell(col('precondition') || 9).value) || undefined,
      expectedResult: cellText(row.getCell(col('expectedresult') || 10).value) || undefined,
      lastRunStatus: 'untested',
      ...(geoOverride ? { meta: { geolocation: geoOverride } } : {}),
      steps: [],
      elements: [],
      createdAt: now,
      updatedAt: now
    };
    byCode.set(code, tc);
    imported.push(tc);
  });

  const stepSheet = workbook.getWorksheet('Steps');
  if (stepSheet) {
    const sHeaders = new Map<string, number>();
    stepSheet.getRow(1).eachCell((cell, colNumber) => {
      sHeaders.set(cellText(cell.value).toLowerCase(), colNumber);
    });
    const scol = (name: string) => sHeaders.get(name.toLowerCase());

    stepSheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const code = cellText(row.getCell(scol('scenariocode') || 1).value);
      const tc = byCode.get(code);
      if (!tc) return;

      const rawType = cellText(row.getCell(scol('type') || 3).value).toLowerCase();
      const rawUrl = cellText(row.getCell(scol('url') || 5).value);
      const rawVal = cellText(row.getCell(scol('value') || 6).value);

      // Map common Excel/QA aliases to native StepType
      let stepType: StepType;
      if (rawType === 'fill') {
        stepType = 'input';
      } else if (rawType === 'assert') {
        stepType = rawVal ? 'assert_text' : 'assert_visible';
      } else if (VALID_STEP_TYPES.has(rawType)) {
        stepType = rawType as StepType;
      } else {
        stepType = 'click';
      }

      // Resolve relative URLs (e.g. "/", "/login") against project baseUrl
      let normalizedUrl = rawUrl;
      if (stepType === 'navigate' && rawUrl && !/^https?:\/\//i.test(rawUrl) && !rawUrl.includes('{{')) {
        const base = (tc.baseUrl || defaultBaseUrl || '').replace(/\/+$/, '');
        if (base) {
          normalizedUrl = `${base}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
        }
      }

      const expRaw = cellText(row.getCell(scol('exploratorystatus') || 9).value).toLowerCase();
      const exploratoryStatus =
        expRaw === 'passed' || expRaw === 'pass'
          ? 'passed'
          : expRaw === 'failed' || expRaw === 'fail'
            ? 'failed'
            : expRaw === 'blocked'
              ? 'blocked'
              : null;

      const step: TestStep = {
        id: `st_${crypto.randomUUID().slice(0, 8)}`,
        testCaseId: tc.id,
        stepOrder: Number(cellText(row.getCell(scol('steporder') || 2).value)) || tc.steps.length + 1,
        type: stepType,
        selector: cellText(row.getCell(scol('selector') || 4).value) || undefined,
        url: normalizedUrl || undefined,
        value: rawVal || undefined,
        description: cellText(row.getCell(scol('description') || 7).value) || undefined,
        expectedStepResult: cellText(row.getCell(scol('expectedstepresult') || 8).value) || undefined,
        exploratoryStatus
      };
      tc.steps.push(step);
    });

    for (const tc of imported) {
      tc.steps.sort((a, b) => a.stepOrder - b.stepOrder);
      tc.steps.forEach((s, idx) => {
        s.stepOrder = idx + 1;
      });
    }
  }

  return imported;
}
