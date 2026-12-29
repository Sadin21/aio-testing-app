import { ExploratoryStatus, TestCase, TestStep } from './types';

/**
 * Recursively expands `call_scenario` steps up to maxDepth while preventing circular references.
 */
export function expandScenarioSteps(
  steps: TestStep[],
  allScenarios: Pick<TestCase, 'id' | 'steps'>[],
  rootScenarioId?: string,
  maxDepth = 8
): TestStep[] {
  const byId = new Map(allScenarios.map((s) => [s.id, s]));

  const walk = (list: TestStep[], visited: Set<string>, depth: number): TestStep[] => {
    if (depth > maxDepth) return [];
    const out: TestStep[] = [];
    for (const step of list) {
      if (step.type === 'call_scenario') {
        const targetId = step.calledScenarioId || step.value;
        if (!targetId || visited.has(targetId)) continue;
        const targetScenario = byId.get(targetId);
        if (!targetScenario || !Array.isArray(targetScenario.steps) || targetScenario.steps.length === 0) {
          continue;
        }
        const nextVisited = new Set(visited);
        nextVisited.add(targetId);
        out.push(...walk(targetScenario.steps, nextVisited, depth + 1));
      } else {
        out.push(step);
      }
    }
    return out;
  };

  const initialVisited = new Set<string>();
  if (rootScenarioId) initialVisited.add(rootScenarioId);
  return walk(steps, initialVisited, 0);
}

/**
 * Derives aggregate exploratory testing status with precedence: failed > blocked > passed > out_of_scope.
 */
export function deriveExploratoryScenarioStatus(steps: Pick<TestStep, 'exploratoryStatus'>[]): ExploratoryStatus | null {
  let hasFailed = false;
  let hasBlocked = false;
  let hasPassed = false;
  let hasOutOfScope = false;
  for (const s of steps) {
    if (s.exploratoryStatus === 'failed') hasFailed = true;
    else if (s.exploratoryStatus === 'blocked') hasBlocked = true;
    else if (s.exploratoryStatus === 'passed') hasPassed = true;
    else if (s.exploratoryStatus === 'out_of_scope') hasOutOfScope = true;
  }
  if (hasFailed) return 'failed';
  if (hasBlocked) return 'blocked';
  if (hasPassed) return 'passed';
  if (hasOutOfScope) return 'out_of_scope';
  return null;
}

/**
 * Interpolates {{var}} and ${var} placeholders against project environment variables (case-insensitive fallback).
 */
export function interpolateVariables(raw: string | undefined, vars: Record<string, string> | undefined): string {
  if (!raw) return '';
  if (!vars || Object.keys(vars).length === 0) return raw;

  const lookup = (key: string): string | undefined => {
    const trimmed = key.trim();
    if (vars[trimmed] !== undefined) return vars[trimmed];
    const lower = trimmed.toLowerCase();
    const matchedKey = Object.keys(vars).find((k) => k.toLowerCase() === lower);
    return matchedKey !== undefined ? vars[matchedKey] : undefined;
  };

  return raw
    .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (full, k: string) => {
      const val = lookup(k);
      return val !== undefined ? val : full;
    })
    .replace(/\$\{\s*([^}]+?)\s*\}/g, (full, k: string) => {
      const val = lookup(k);
      return val !== undefined ? val : full;
    });
}
