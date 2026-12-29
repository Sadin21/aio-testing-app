import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import type { AuthRoleDef, Project, StepType, TestCase, TestStep } from '@aio-testing/shared';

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
  'api_request',
  'assertion',
  'assert_url',
  'scroll',
  'screenshot',
  'maximize_window',
  'call_scenario'
]);

const OUT_OF_SCOPE_CATEGORIES = new Set<string>([
  'db_seed',
  'rate_limit',
  'multi_viewport',
  'concurrency',
  'security_deep',
  'manual_visual'
]);

function normalizeCategory(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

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
    { header: 'Geolocation', key: 'geolocation', width: 14 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'AuthRole', key: 'authRole', width: 16 }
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

  // Self-documenting Guide sheet so agents & humans never miss import rules
  const guideSheet = workbook.addWorksheet('Guide');
  guideSheet.columns = [
    { header: 'Topik', key: 'topic', width: 30 },
    { header: 'Aturan Wajib / Contoh', key: 'rule', width: 90 }
  ];
  guideSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' }
  };
  guideSheet.getRow(1).font = { bold: true, color: { argb: 'FFF1F5F9' } };
  const guideRows = [
    ['0. WAJIB Ikuti Standar Dokumen', 'Wajib mengikuti runbooks/testing/20261229-standar-template-import-excel-aio-testing.md (repo development-docs) sebelum mengisi & mengimpor file .xlsx ini.'],
    ['1. Step Pertama Wajib navigate', 'Setiap test case UI wajib diawali StepOrder=1 Type=navigate (URL relatif seperti "/" atau "/login" otomatis digabung dengan BaseURL).'],
    ['2. Environment Variable ({{VAR}})', 'Gunakan kurung kurawal ganda, mis. {{PASSWORD_UJI_LOKAL}} atau {{BASE_URL}}. Jangan pakai <PLACEHOLDER> atau hardcode password asli.'],
    ['3. Kolom Geolocation (Test Cases)', 'allow = beri izin lokasi & koordinat default (-6.2088, 106.8456) | deny = tolak lokasi (untuk test bypass/negatif geo) | kosong = ikuti setting project.'],
    ['4. Tipe Step Valid (Steps)', 'navigate, click, input (alias: fill), select, toggle, submit, hover, wait, keypress, scroll, screenshot, maximize_window, file_upload, assert_visible, assert_text (alias: assert), assert_css, assert_a11y, assert_url, call_scenario.'],
    ['5. Jangan Pakai api_request di UI', 'Uji API murni (CSRF 419, rate limit 429, batas panjang, guard invalid) ditulis sebagai Laravel Pest test atau dijalankan di API Testing Runner — bukan di sheet Steps UI.'],
    ['6. Cek Gaya CSS & Overflow', 'Gunakan Type=assert_css dengan Value="height=40px", "width=200px", "background-color=#1D7F56", atau "no_overflow" (cek horizontal overflow).'],
    ['7. Audit Aksesibilitas (WCAG)', 'Gunakan Type=assert_a11y (otomatis menjalankan axe-core pada Selector atau seluruh halaman jika Selector kosong).'],
    ['8. Nilai Input vs Hidden Input', 'assert_text otomatis memakai inputValue() untuk <input>/<textarea>/<select>. Hindari assert_visible/assert_text pada <input type="hidden">.'],
    ['9. Status ExploratoryStatus', 'Gunakan passed / failed / blocked / out_of_scope (alias PASS/FAIL/OOS otomatis dipetakan; PENDING menjadi kosong/null). Test case LastStatus=out_of_scope dilewati tanpa dijalankan dan tidak dihitung failed.'],
    ['10. Kolom Category (Auto-Scope)', 'In-scope MVP 1: business_flow, ui_design, ux_interaction, defect_reporting, security_basic. Auto out_of_scope: db_seed, rate_limit, multi_viewport, concurrency, security_deep, manual_visual.'],
    ['11. Kolom AuthRole (Multi-Role / BAC)', 'Isi nama role (mis. admin, user_a, user_b) untuk memakai file sesi terpisah (auth_sessions/<role>.json) saat uji Broken Access Control antar role. Isi "none" / "guest" untuk paksa tanpa sesi login.'],
    ['12. Uji Sesi Setelah Logout', 'Contoh alur step: (1) navigate /login -> (2) input email & password -> (3) click submit -> (4) click logout -> (5) navigate /dashboard -> (6) assert_url /login (pastikan sesi benar-benar berakhir).']
  ];
  for (const [topic, rule] of guideRows) {
    guideSheet.addRow({ topic, rule });
  }

  const rolesSheet = workbook.addWorksheet('Auth Roles');
  rolesSheet.columns = [
    { header: 'RoleKey', key: 'key', width: 20 },
    { header: 'Label', key: 'label', width: 26 },
    { header: 'Description', key: 'description', width: 48 }
  ];
  rolesSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' }
  };
  rolesSheet.getRow(1).font = { bold: true, color: { argb: 'FFF8FAFC' } };
  for (const role of project.settings?.authRoles || []) {
    rolesSheet.addRow({
      key: role.key,
      label: role.label || '',
      description: role.description || ''
    });
  }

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
          : '',
      category: typeof tc.meta?.category === 'string' ? tc.meta.category : '',
      authRole: typeof tc.meta?.authRole === 'string' ? tc.meta.authRole : ''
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

  const categoryList =
    '"business_flow,ui_design,ux_interaction,defect_reporting,security_basic,db_seed,rate_limit,multi_viewport,concurrency,security_deep,manual_visual"';
  const maxCategoryRow = Math.max(500, (project.testCases?.length || 0) + 100);
  for (let r = 2; r <= maxCategoryRow; r++) {
    tcSheet.getCell(`M${r}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: [categoryList],
      showErrorMessage: true,
      errorTitle: 'Category tidak valid',
      error:
        'Pilih dari daftar: business_flow, ui_design, ux_interaction, defect_reporting, security_basic, db_seed, rate_limit, multi_viewport, concurrency, security_deep, manual_visual.'
    };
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

    const categoryCol = col('category') || col('scopetag') || col('casebasis') || col('scopebasis');
    const categoryRaw = categoryCol ? normalizeCategory(cellText(row.getCell(categoryCol).value)) : '';
    const isCategoryOutOfScope = categoryRaw !== '' && OUT_OF_SCOPE_CATEGORIES.has(categoryRaw);

    const lastStatusRaw = col('laststatus') ? cellText(row.getCell(col('laststatus')!).value).toLowerCase() : '';
    const isOutOfScope =
      isCategoryOutOfScope ||
      lastStatusRaw === 'out_of_scope' ||
      lastStatusRaw === 'out of scope' ||
      lastStatusRaw === 'out-of-scope' ||
      lastStatusRaw === 'oos';

    const authRoleCol = col('authrole') || col('role');
    const authRoleRaw = authRoleCol ? cellText(row.getCell(authRoleCol).value).trim().toLowerCase() : '';

    const meta: Record<string, unknown> = {};
    if (geoOverride) meta.geolocation = geoOverride;
    if (categoryRaw) meta.category = categoryRaw;
    if (isOutOfScope) meta.outOfScope = true;
    if (authRoleRaw) meta.authRole = authRoleRaw;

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
      lastRunStatus: isOutOfScope ? 'out_of_scope' : 'untested',
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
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
              : expRaw === 'out_of_scope' || expRaw === 'out of scope' || expRaw === 'out-of-scope' || expRaw === 'oos'
                ? 'out_of_scope'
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

export async function importAuthRolesFromXlsx(buffer: Buffer): Promise<AuthRoleDef[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const rolesSheet =
    wb.getWorksheet('Auth Roles') ||
    wb.worksheets.find((w) => w.name.toLowerCase().includes('role'));
  if (!rolesSheet) return [];

  const headerMap = new Map<string, number>();
  rolesSheet.getRow(1).eachCell((cell, colNumber) => {
    headerMap.set(cellText(cell.value).toLowerCase(), colNumber);
  });
  const col = (names: string[]) => {
    for (const n of names) {
      const idx = headerMap.get(n);
      if (idx) return idx;
    }
    return undefined;
  };
  const keyCol = col(['rolekey', 'key', 'role', 'authrole']) || 1;
  const labelCol = col(['label', 'name', 'displayname']) || 2;
  const descCol = col(['description', 'desc', 'notes', 'note']) || 3;

  const result: AuthRoleDef[] = [];
  const seen = new Set<string>();
  rolesSheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const rawKey = cellText(row.getCell(keyCol).value)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    if (!rawKey || rawKey === 'default' || rawKey === 'none' || rawKey === 'guest' || rawKey === 'anonymous') {
      return;
    }
    if (seen.has(rawKey)) return;
    seen.add(rawKey);
    const label = cellText(row.getCell(labelCol).value).trim();
    const description = cellText(row.getCell(descCol).value).trim();
    result.push({
      key: rawKey,
      ...(label ? { label } : {}),
      ...(description ? { description } : {})
    });
  });
  return result;
}

export async function exportAuthRolesTemplateXlsx(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'aio-testing-app';
  workbook.created = new Date();

  const rolesSheet = workbook.addWorksheet('Auth Roles');
  rolesSheet.columns = [
    { header: 'RoleKey', key: 'key', width: 22 },
    { header: 'Label', key: 'label', width: 28 },
    { header: 'Description', key: 'description', width: 48 }
  ];
  rolesSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF0F172A' }
  };
  rolesSheet.getRow(1).font = { bold: true, color: { argb: 'FFF8FAFC' } };
  rolesSheet.addRow({ key: 'admin', label: 'Admin ERP', description: 'Akses penuh semua menu' });
  rolesSheet.addRow({ key: 'staff', label: 'Staff Operasional', description: 'Akses terbatas modul operasional' });
  rolesSheet.addRow({ key: 'finance', label: 'Finance', description: 'Akses invoice dan pembayaran' });

  const guideSheet = workbook.addWorksheet('Guide');
  guideSheet.columns = [
    { header: 'Topik', key: 'topic', width: 28 },
    { header: 'Aturan', key: 'rule', width: 80 }
  ];
  guideSheet.getRow(1).fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' }
  };
  guideSheet.getRow(1).font = { bold: true, color: { argb: 'FFF1F5F9' } };
  guideSheet.addRow({ topic: 'RoleKey', rule: 'Otomatis dinormalisasi ke huruf kecil & underscore (mis. "Admin ERP" -> "admin_erp").' });
  guideSheet.addRow({ topic: 'Kata Reserved', rule: 'default, none, guest, dan anonymous diabaikan karena sudah jadi opsi bawaan sistem.' });
  guideSheet.addRow({ topic: 'Cara Import', rule: 'Import file .xlsx ini lewat tombol Import Excel di proyek — role otomatis di-merge ke database SQLite.' });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
