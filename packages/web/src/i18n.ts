export type AppLang = 'id' | 'en';

export const APP_LANGUAGES: Array<{ code: AppLang; label: string; rtl?: boolean }> = [
  { code: 'id', label: 'Bahasa Indonesia (ID)' },
  { code: 'en', label: 'English (EN)' }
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
  en: { projects: 'Projects', testCases: 'Test Cases', steps: 'Steps', elements: 'Elements', results: 'Results & History', schedules: 'Schedules & CI', apiExport: 'API & Export', settings: 'Settings & Env', guide: 'Guide', run: 'Run', record: 'Record', stopRecord: 'Stop Record', addStep: 'Add Step' }
};

export function getUiStrings(lang: AppLang): UiStrings {
  return STRINGS[lang] || STRINGS.id;
}

export function isRtlLang(_lang: AppLang): boolean {
  return false;
}

export const FOLDER_ICONS = [
  '📁', '📂', '🗂️', '🧪', '🔐', '💳', '🛒', '👤',
  '📊', '⚙️', '🌐', '📱', '🔌', '🚀', '🐛', '✅'
];
