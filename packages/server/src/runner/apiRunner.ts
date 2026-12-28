import {
  extractJsonPathValue,
  interpolateVariables,
  type ApiAssertion,
  type ApiSpec
} from '@aio-testing/shared';

export interface ApiRunOptions {
  baseUrl?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface ApiAssertionResult {
  id: string;
  passed: boolean;
  message: string;
}

export interface ApiRunResult {
  status: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  data: unknown;
  rawBody: string;
  sizeBytes: number;
  timestamp: number;
  error?: string;
  assertionResults: ApiAssertionResult[];
}

function evaluateAssertion(
  a: ApiAssertion,
  status: number,
  durationMs: number,
  jsonData: unknown,
  headers: Record<string, string>
): { passed: boolean; message: string } {
  const expected = a.expectedValue ?? '';
  let actual = '';
  if (a.target === 'status_code') actual = String(status);
  else if (a.target === 'response_time_ms') actual = String(durationMs);
  else if (a.target === 'header') actual = headers[(a.property || '').toLowerCase()] ?? '';
  else if (a.target === 'json_body') actual = extractJsonPathValue(jsonData, a.property || '') ?? '';

  switch (a.operator) {
    case 'equal':
      return { passed: actual === expected, message: `${a.target} "${actual}" == "${expected}"` };
    case 'contains':
      return {
        passed: actual.toLowerCase().includes(expected.toLowerCase()),
        message: `${a.target} "${actual}" contains "${expected}"`
      };
    case 'less_than':
      return {
        passed: Number(actual) < Number(expected),
        message: `${a.target} ${actual} < ${expected}`
      };
    case 'greater_than':
      return {
        passed: Number(actual) > Number(expected),
        message: `${a.target} ${actual} > ${expected}`
      };
    case 'exists':
      return { passed: actual !== '', message: `${a.target} exists (${actual ? 'yes' : 'no'})` };
    default:
      return { passed: false, message: `Unsupported operator: ${a.operator}` };
  }
}

export async function executeApiRequest(spec: ApiSpec, options: ApiRunOptions = {}): Promise<ApiRunResult> {
  const startTime = Date.now();
  const vars = options.env || {};
  let targetUrl = interpolateVariables((spec.endpoint || '').trim(), vars);

  if (!/^https?:\/\//i.test(targetUrl)) {
    const base = (options.baseUrl || '').replace(/\/$/, '');
    const p = targetUrl.startsWith('/') ? targetUrl : `/${targetUrl}`;
    targetUrl = `${base}${p}`;
  }

  // Strict scheme validation (only http/https allowed)
  if (!/^https?:\/\//i.test(targetUrl)) {
    return {
      status: 0,
      statusText: 'Invalid URL',
      durationMs: 0,
      headers: {},
      data: null,
      rawBody: '',
      sizeBytes: 0,
      timestamp: Date.now(),
      error: `Only http:// and https:// URLs are allowed: "${targetUrl}"`,
      assertionResults: [{ id: 'url_validation', passed: false, message: 'Invalid URL scheme' }]
    };
  }

  try {
    const urlObj = new URL(targetUrl);
    // Security fix (SEC-003): block link-local cloud metadata IPs to mitigate SSRF
    const hostLower = urlObj.hostname.toLowerCase();
    if (hostLower === '169.254.169.254' || hostLower === 'metadata.google.internal') {
      return {
        status: 0,
        statusText: 'Blocked URL',
        durationMs: 0,
        headers: {},
        data: null,
        rawBody: '',
        sizeBytes: 0,
        timestamp: Date.now(),
        error: `Blocked metadata endpoint: "${urlObj.hostname}"`,
        assertionResults: [{ id: 'ssrf_guard', passed: false, message: 'Metadata host blocked' }]
      };
    }
    for (const q of spec.queryParams || []) {
      if (q.enabled && q.key.trim()) {
        urlObj.searchParams.append(
          interpolateVariables(q.key.trim(), vars),
          interpolateVariables(q.value ?? '', vars)
        );
      }
    }
    targetUrl = urlObj.toString();
  } catch {
    return {
      status: 0,
      statusText: 'Invalid URL',
      durationMs: 0,
      headers: {},
      data: null,
      rawBody: '',
      sizeBytes: 0,
      timestamp: Date.now(),
      error: `Malformed URL: "${targetUrl}"`,
      assertionResults: [{ id: 'url_validation', passed: false, message: 'Malformed URL' }]
    };
  }

  const requestHeaders: Record<string, string> = { Accept: 'application/json, text/plain, */*' };
  for (const h of spec.headers || []) {
    if (h.enabled && h.key.trim()) {
      requestHeaders[interpolateVariables(h.key.trim(), vars)] = interpolateVariables(h.value ?? '', vars);
    }
  }

  let body: string | undefined;
  if (spec.method !== 'GET' && spec.method !== 'HEAD' && spec.bodyType !== 'none' && spec.bodyContent) {
    body = interpolateVariables(spec.bodyContent, vars);
    if (spec.bodyType === 'json' && !requestHeaders['Content-Type'] && !requestHeaders['content-type']) {
      requestHeaders['Content-Type'] = 'application/json';
    }
  }

  const timeoutMs = options.timeoutMs ?? 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(targetUrl, {
      method: spec.method,
      headers: requestHeaders,
      body,
      signal: controller.signal
    });
    clearTimeout(timer);
    const durationMs = Date.now() - startTime;
    const rawBody = await response.text();
    const sizeBytes = Buffer.byteLength(rawBody, 'utf8');
    let jsonData: unknown = null;
    try {
      jsonData = JSON.parse(rawBody);
    } catch {
      jsonData = null;
    }
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((v, k) => {
      responseHeaders[k.toLowerCase()] = v;
    });

    const assertionResults: ApiAssertionResult[] = [];
    if (Array.isArray(spec.assertions) && spec.assertions.length > 0) {
      for (const a of spec.assertions) {
        const res = evaluateAssertion(a, response.status, durationMs, jsonData, responseHeaders);
        assertionResults.push({ id: a.id, passed: res.passed, message: res.message });
      }
    } else {
      const ok = response.status >= 200 && response.status < 400;
      assertionResults.push({
        id: 'default_status',
        passed: ok,
        message: `Status ${response.status} ${response.statusText}`
      });
    }

    return {
      status: response.status,
      statusText: response.statusText,
      durationMs,
      headers: responseHeaders,
      data: jsonData,
      rawBody,
      sizeBytes,
      timestamp: Date.now(),
      assertionResults
    };
  } catch (err) {
    clearTimeout(timer);
    const durationMs = Date.now() - startTime;
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      status: 0,
      statusText: 'Connection Error',
      durationMs,
      headers: {},
      data: null,
      rawBody: '',
      sizeBytes: 0,
      timestamp: Date.now(),
      error: errorMsg,
      assertionResults: [{ id: 'error_assertion', passed: false, message: `Request failed: ${errorMsg}` }]
    };
  }
}
