export type AppLang = 'en' | 'id' | 'ms' | 'th' | 'de' | 'fr' | 'zh' | 'ja' | 'ko' | 'ar';

export const APP_LANGUAGES: Array<{ code: AppLang; label: string; rtl?: boolean }> = [
  { code: 'id', label: 'Bahasa Indonesia (ID)' },
  { code: 'en', label: 'English (EN)' },
  { code: 'ms', label: 'Bahasa Melayu (MS)' },
  { code: 'th', label: 'ไทย (TH)' },
  { code: 'de', label: 'Deutsch (DE)' },
  { code: 'fr', label: 'Français (FR)' },
  { code: 'zh', label: '中文 (ZH)' },
  { code: 'ja', label: '日本語 (JA)' },
  { code: 'ko', label: '한국어 (KO)' },
  { code: 'ar', label: 'العربية (AR)', rtl: true }
];

export interface UiStrings {
  projects: string;
  testCases: string;
  steps: string;
  elements: string;
  results: string;
  schedules: string;
  apiExport: string;
  settings: string;
  guide: string;
  run: string;
  record: string;
  stopRecord: string;
  addStep: string;
}

const STRINGS: Record<AppLang, UiStrings> = {
  id: { projects: 'Projects', testCases: 'Test Cases', steps: 'Steps', elements: 'Elements', results: 'Results & History', schedules: 'Schedules & CI', apiExport: 'API & Export', settings: 'Settings & Env', guide: 'Panduan', run: 'Run', record: 'Record', stopRecord: 'Stop Record', addStep: 'Tambah Step' },
  en: { projects: 'Projects', testCases: 'Test Cases', steps: 'Steps', elements: 'Elements', results: 'Results & History', schedules: 'Schedules & CI', apiExport: 'API & Export', settings: 'Settings & Env', guide: 'Guide', run: 'Run', record: 'Record', stopRecord: 'Stop Record', addStep: 'Add Step' },
  ms: { projects: 'Projek', testCases: 'Kes Ujian', steps: 'Langkah', elements: 'Elemen', results: 'Keputusan', schedules: 'Jadual & CI', apiExport: 'API & Eksport', settings: 'Tetapan', guide: 'Panduan', run: 'Jalankan', record: 'Rakam', stopRecord: 'Henti Rakam', addStep: 'Tambah Langkah' },
  th: { projects: 'โปรเจกต์', testCases: 'เทสต์เคส', steps: 'ขั้นตอน', elements: 'เอลิเมนต์', results: 'ผลลัพธ์', schedules: 'ตารางเวลา', apiExport: 'API & ส่งออก', settings: 'ตั้งค่า', guide: 'คู่มือ', run: 'รัน', record: 'บันทึก', stopRecord: 'หยุดบันทึก', addStep: 'เพิ่มขั้นตอน' },
  de: { projects: 'Projekte', testCases: 'Testfälle', steps: 'Schritte', elements: 'Elemente', results: 'Ergebnisse', schedules: 'Zeitpläne & CI', apiExport: 'API & Export', settings: 'Einstellungen', guide: 'Anleitung', run: 'Starten', record: 'Aufnehmen', stopRecord: 'Stopp', addStep: 'Schritt hinzufügen' },
  fr: { projects: 'Projets', testCases: 'Scénarios', steps: 'Étapes', elements: 'Éléments', results: 'Résultats', schedules: 'Planification', apiExport: 'API & Export', settings: 'Paramètres', guide: 'Guide', run: 'Exécuter', record: 'Enregistrer', stopRecord: 'Arrêter', addStep: 'Ajouter étape' },
  zh: { projects: '项目', testCases: '测试用例', steps: '步骤', elements: '元素库', results: '运行结果', schedules: '定时与CI', apiExport: 'API与导出', settings: '设置', guide: '指南', run: '运行', record: '录制', stopRecord: '停止录制', addStep: '添加步骤' },
  ja: { projects: 'プロジェクト', testCases: 'テストケース', steps: 'ステップ', elements: '要素', results: '実行結果', schedules: 'スケジュール', apiExport: 'API & エクスポート', settings: '設定', guide: 'ガイド', run: '実行', record: '録画', stopRecord: '停止', addStep: 'ステップ追加' },
  ko: { projects: '프로젝트', testCases: '테스트 케이스', steps: '단계', elements: '요소', results: '실행 결과', schedules: '스케줄 & CI', apiExport: 'API & 내보내기', settings: '설정', guide: '가이드', run: '실행', record: '녹화', stopRecord: '녹화 중지', addStep: '단계 추가' },
  ar: { projects: 'المشاريع', testCases: 'حالات الاختبار', steps: 'الخطوات', elements: 'العناصر', results: 'النتائج', schedules: 'الجدولة', apiExport: 'API والتصدير', settings: 'الإعدادات', guide: 'الدليل', run: 'تشغيل', record: 'تسجيل', stopRecord: 'إيقاف', addStep: 'إضافة خطوة' }
};

export function getUiStrings(lang: AppLang): UiStrings {
  return STRINGS[lang] || STRINGS.id;
}

export function isRtlLang(lang: AppLang): boolean {
  return lang === 'ar';
}

export const FOLDER_ICONS = [
  '📁', '📂', '🗂️', '🧪', '🔐', '💳', '🛒', '👤',
  '📊', '⚙️', '🌐', '📱', '🔌', '🚀', '🐛', '✅'
];
