import crypto from 'node:crypto';
import type { TestCase, TestStep } from '@aio-testing/shared';

function cloneStepsWithNewIds(steps: TestStep[], newTcId: string): TestStep[] {
  return (steps || []).map((s, idx) => ({
    ...s,
    id: `st_${crypto.randomUUID().slice(0, 8)}`,
    testCaseId: newTcId,
    stepOrder: idx + 1
  }));
}

/**
 * Element-Driven Multi-Scenario Generator (v1.4.0 parity)
 * Inspects actual input/upload/select elements to avoid irrelevant cases
 * (e.g. does not generate SQLi tests on upload-only forms).
 */
export function generateScenarioVariations(source: TestCase): TestCase[] {
  const now = Date.now();
  const generated: TestCase[] = [];
  const steps = source.steps || [];

  const textInputs = steps.filter((s) => s.type === 'input');
  const uploadSteps = steps.filter((s) => s.type === 'file_upload');

  const isEmailField = (s: TestStep) =>
    /email|mail/i.test(`${s.selector || ''} ${s.target?.attributes?.name || ''} ${s.target?.attributes?.placeholder || ''}`);
  const isPasswordField = (s: TestStep) =>
    /pass|pwd/i.test(`${s.selector || ''} ${s.target?.attributes?.name || ''} ${s.target?.attributes?.placeholder || ''}`);

  const makeVariant = (suffix: string, label: string, testType: TestCase['testType'], mutator: (cloned: TestStep[]) => void) => {
    const id = `tc_${crypto.randomUUID().slice(0, 8)}`;
    const cloned = cloneStepsWithNewIds(steps, id);
    mutator(cloned);
    generated.push({
      ...source,
      id,
      scenarioCode: `${source.scenarioCode}-${suffix}`,
      name: `${source.name} (${label})`,
      testType,
      priority: 'medium',
      lastRunStatus: 'untested',
      steps: cloned,
      elements: [],
      createdAt: now,
      updatedAt: now
    });
  };

  if (textInputs.length > 0) {
    makeVariant('NEG-EMPTY', 'Empty Required Input', 'negative', (cloned) => {
      const target = cloned.find((s) => s.type === 'input');
      if (target) target.value = '';
    });

    if (textInputs.some(isEmailField)) {
      makeVariant('NEG-EMAIL', 'Invalid Email Format', 'negative', (cloned) => {
        const target = cloned.find((s) => s.type === 'input' && isEmailField(s));
        if (target) target.value = 'not-an-email@@';
      });
    }

    if (textInputs.some(isPasswordField)) {
      makeVariant('BND-PASS', 'Short Password Boundary', 'edge', (cloned) => {
        const target = cloned.find((s) => s.type === 'input' && isPasswordField(s));
        if (target) target.value = '12';
      });
    }

    // Only emit SQLi / XSS security check when there are non-upload text inputs
    makeVariant('SEC-XSS', 'XSS Payload Check', 'edge', (cloned) => {
      const target = cloned.find((s) => s.type === 'input' && !isPasswordField(s));
      if (target) target.value = '<script>alert(1)</script>';
    });
  }

  if (uploadSteps.length > 0) {
    makeVariant('NEG-FILE', 'Invalid File Extension Upload', 'negative', (cloned) => {
      const target = cloned.find((s) => s.type === 'file_upload');
      if (target) target.value = 'invalid-test.exe';
    });
  }

  return generated;
}
