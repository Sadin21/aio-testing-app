import type { TestCase } from './types';

export interface ApiKeyValue {
  key: string;
  value: string;
  enabled: boolean;
}

export interface ApiAssertion {
  id: string;
  target: 'status_code' | 'response_time_ms' | 'json_body' | 'header';
  property?: string;
  operator: 'equal' | 'contains' | 'less_than' | 'greater_than' | 'exists';
  expectedValue: string;
}

export interface ApiSpec {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
  endpoint: string;
  headers?: ApiKeyValue[];
  queryParams?: ApiKeyValue[];
  bodyType?: 'none' | 'json' | 'text';
  bodyContent?: string;
  assertions?: ApiAssertion[];
}

export function generateGherkinFromScenario(tc: TestCase, projectBaseUrl?: string): string {
  const code = tc.scenarioCode || 'TS-001';
  const name = tc.name || 'Unnamed Scenario';
  const moduleName = tc.module || 'Core Feature';
  const isApi = tc.platform === 'api' || Boolean(tc.apiSpec);
  const spec = tc.apiSpec as ApiSpec | null | undefined;

  const tags = [
    `@${code.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}`,
    `@${tc.testType || 'positive'}`,
    `@priority_${tc.priority || 'medium'}`,
    ...(isApi ? ['@api', ...(spec?.method ? [`@http_${spec.method.toLowerCase()}`] : [])] : ['@web', '@e2e'])
  ];

  const lines: string[] = [
    tags.join(' '),
    `Feature: ${moduleName} - ${name}`,
    ...(tc.description ? [`  ${tc.description.replace(/\n/g, ' ')}`] : []),
    '',
    `  Scenario: [${code}] ${name}`
  ];

  if (isApi && spec) {
    const targetUrl = spec.endpoint || tc.baseUrl || projectBaseUrl || 'https://api.example.com';
    lines.push(`    Given the API target endpoint is "${targetUrl}"`);
    lines.push(`    And the HTTP request method is "${spec.method}"`);
    const activeHeaders = (spec.headers || []).filter((h) => h.enabled && h.key);
    if (activeHeaders.length > 0) {
      lines.push(`    And the following request headers are set:`);
      lines.push(`      | Header Name | Header Value |`);
      activeHeaders.forEach((h) => lines.push(`      | ${h.key} | ${h.value} |`));
    }
    if (spec.bodyType && spec.bodyType !== 'none' && spec.bodyContent) {
      lines.push(`    And the request body payload is configured as ${spec.bodyType.toUpperCase()}:`);
      lines.push(`      """`);
      spec.bodyContent.split('\n').forEach((l) => lines.push(`      ${l}`));
      lines.push(`      """`);
    }
    lines.push(`    When the client executes the "${spec.method}" request`);
    const assertions = spec.assertions || [];
    if (assertions.length > 0) {
      assertions.forEach((a, idx) => {
        const kw = idx === 0 ? 'Then' : 'And';
        if (a.target === 'status_code') {
          lines.push(`    ${kw} the response status code should ${a.operator} ${a.expectedValue}`);
        } else if (a.target === 'response_time_ms') {
          lines.push(`    ${kw} the response time in milliseconds should be ${a.operator} ${a.expectedValue}`);
        } else if (a.target === 'json_body') {
          lines.push(`    ${kw} the JSON path "${a.property || 'data'}" should ${a.operator} "${a.expectedValue}"`);
        } else {
          lines.push(`    ${kw} the response header "${a.property || 'content-type'}" should ${a.operator} "${a.expectedValue}"`);
        }
      });
    } else {
      lines.push(`    Then the response status code should equal 200`);
    }
  } else {
    const startUrl = tc.baseUrl || projectBaseUrl || 'https://example.com';
    lines.push(`    Given user navigates to "${startUrl}"`);
    for (const st of tc.steps || []) {
      const sel = st.selector || st.target?.selectors?.primary || 'element';
      switch (st.type) {
        case 'navigate':
          lines.push(`    When user navigates to "${st.url || st.value || startUrl}"`);
          break;
        case 'click':
          lines.push(`    And user clicks "${sel}"`);
          break;
        case 'input':
          lines.push(`    And user enters "${st.value || ''}" into "${sel}"`);
          break;
        case 'select':
          lines.push(`    And user selects "${st.value || ''}" from "${sel}"`);
          break;
        case 'assert_visible':
          lines.push(`    Then element "${sel}" should be visible`);
          break;
        case 'assert_text':
        case 'assertion':
          lines.push(`    Then element "${sel}" should contain text "${st.value || ''}"`);
          break;
        case 'assert_url':
          lines.push(`    Then the current URL should contain "${st.value || ''}"`);
          break;
        default:
          lines.push(`    And user performs "${st.type}" on "${sel}"`);
      }
    }
  }

  return lines.join('\n') + '\n';
}

export function parseGherkinSummary(content: string): {
  feature: string | null;
  tags: string[];
  scenarios: string[];
  stepCount: number;
} {
  const lines = content.split(/\r?\n/).map((l) => l.trim());
  let feature: string | null = null;
  const tags: string[] = [];
  const scenarios: string[] = [];
  let stepCount = 0;

  for (const l of lines) {
    if (l.startsWith('@')) tags.push(...l.split(/\s+/).filter((t) => t.startsWith('@')));
    else if (l.startsWith('Feature:')) feature = l.slice('Feature:'.length).trim();
    else if (l.startsWith('Scenario:')) scenarios.push(l.slice('Scenario:'.length).trim());
    else if (/^(Given|When|Then|And|But)\b/.test(l)) stepCount++;
  }

  return { feature, tags, scenarios, stepCount };
}
