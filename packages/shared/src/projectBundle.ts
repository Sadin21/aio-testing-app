import type { GlobalSettings, Project } from './types';

export const AIO_BUNDLE_EXTENSION = 'aio-testing';
export const AIO_BUNDLE_MIME = 'application/x-aio-testing+json';

export interface ProjectBundle {
  format: 'aio-testing-bundle';
  formatVersion: 1;
  exportedAt: number;
  project: Project;
  globalSettings?: GlobalSettings;
}

export function createProjectBundle(project: Project, globalSettings?: GlobalSettings): ProjectBundle {
  return {
    format: 'aio-testing-bundle',
    formatVersion: 1,
    exportedAt: Date.now(),
    project,
    globalSettings
  };
}

export function parseProjectBundle(raw: unknown): { project: Project; globalSettings?: GlobalSettings } {
  const data = typeof raw === 'string' ? (JSON.parse(raw) as Record<string, unknown>) : (raw as Record<string, unknown>);
  if (!data || typeof data !== 'object') {
    throw new Error('Format bundle tidak valid.');
  }
  if (data.project && typeof data.project === 'object') {
    return {
      project: data.project as Project,
      globalSettings: data.globalSettings as GlobalSettings | undefined
    };
  }
  // Accept raw Project JSON as fallback
  if (typeof data.name === 'string' && Array.isArray(data.testCases)) {
    return { project: data as unknown as Project };
  }
  throw new Error('Bundle tidak mengandung object project yang valid.');
}

export function extractJsonPathValue(data: unknown, jsonPath: string): string | undefined {
  if (data === null || data === undefined || !jsonPath) return undefined;
  const cleaned = jsonPath.trim().replace(/^\$\.?/, '');
  if (!cleaned) return typeof data === 'object' ? JSON.stringify(data) : String(data);
  const tokens = cleaned
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  let cur: unknown = data;
  for (const tok of tokens) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[tok];
  }
  if (cur === undefined || cur === null) return undefined;
  return typeof cur === 'object' ? JSON.stringify(cur) : String(cur);
}
