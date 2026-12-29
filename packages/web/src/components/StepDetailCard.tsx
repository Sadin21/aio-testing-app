import React from 'react';
import type { StepResult } from '../types';

interface Props {
  result: StepResult;
}

export function StepDetailCard({ result: r }: Props) {
  const hasDetails = Boolean(
    r.targetUrl ||
      r.requestPayload ||
      r.responseActual ||
      r.expected ||
      (r.attempts && r.attempts > 1) ||
      (r.consoleErrors && r.consoleErrors.length > 0) ||
      (r.httpErrors && r.httpErrors.length > 0)
  );
  if (!hasDetails) return null;

  return (
    <details
      open={r.status === 'failed'}
      className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2 text-[11.5px]"
    >
      <summary className="cursor-pointer select-none font-semibold text-[var(--text-secondary)]">
        Detail Teknis {r.attempts && r.attempts > 1 ? `(${r.attempts}x attempts)` : ''}
      </summary>
      <div className="mt-2 grid grid-cols-[118px_1fr] gap-x-2.5 gap-y-1.5">
        {r.targetUrl && (
          <>
            <span className="text-[var(--text-muted)]">URL Halaman:</span>
            <code className="break-all font-mono text-[var(--info)]">{r.targetUrl}</code>
          </>
        )}
        {r.requestPayload && (
          <>
            <span className="text-[var(--text-muted)]">Payload/Request:</span>
            <code className="break-all font-mono text-[var(--warn)]">{r.requestPayload}</code>
          </>
        )}
        {r.expected && (
          <>
            <span className="text-[var(--text-muted)]">Expected:</span>
            <code className="break-all font-mono text-[var(--text-primary)]">{r.expected}</code>
          </>
        )}
        {r.responseActual && (
          <>
            <span className="text-[var(--text-muted)]">Response/Actual:</span>
            <code
              className={`break-all font-mono ${
                r.status === 'passed' ? 'text-[var(--success)]' : 'text-[var(--danger)]'
              }`}
            >
              {r.responseActual}
            </code>
          </>
        )}
        {r.httpErrors && r.httpErrors.length > 0 && (
          <>
            <span className="text-[var(--text-muted)]">HTTP ≥400:</span>
            <code className="break-all font-mono text-[var(--danger)]">{r.httpErrors.join(' | ')}</code>
          </>
        )}
        {r.consoleErrors && r.consoleErrors.length > 0 && (
          <>
            <span className="text-[var(--text-muted)]">Console Error:</span>
            <code className="break-all font-mono text-[var(--danger)]">{r.consoleErrors.join(' | ')}</code>
          </>
        )}
      </div>
    </details>
  );
}
