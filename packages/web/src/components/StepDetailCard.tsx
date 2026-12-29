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
      style={{
        marginTop: 6,
        background: '#020617',
        border: '1px solid #334155',
        borderRadius: 6,
        padding: '5px 8px',
        fontSize: 11
      }}
    >
      <summary style={{ cursor: 'pointer', color: '#94a3b8', fontWeight: 600 }}>
        Detail Teknis {r.attempts && r.attempts > 1 ? `(${r.attempts}x attempts)` : ''}
      </summary>
      <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '4px 8px', marginTop: 6 }}>
        {r.targetUrl && (
          <>
            <span className="muted">URL Halaman:</span>
            <code style={{ color: '#7dd3fc', wordBreak: 'break-all' }}>{r.targetUrl}</code>
          </>
        )}
        {r.requestPayload && (
          <>
            <span className="muted">Payload/Request:</span>
            <code style={{ color: '#fde68a', wordBreak: 'break-all' }}>{r.requestPayload}</code>
          </>
        )}
        {r.expected && (
          <>
            <span className="muted">Expected:</span>
            <code style={{ color: '#93c5fd', wordBreak: 'break-all' }}>{r.expected}</code>
          </>
        )}
        {r.responseActual && (
          <>
            <span className="muted">Response/Actual:</span>
            <code
              style={{
                color: r.status === 'passed' ? '#6ee7b7' : '#fca5a5',
                wordBreak: 'break-all'
              }}
            >
              {r.responseActual}
            </code>
          </>
        )}
        {r.httpErrors && r.httpErrors.length > 0 && (
          <>
            <span className="muted">HTTP ≥400:</span>
            <code style={{ color: '#fca5a5', wordBreak: 'break-all' }}>{r.httpErrors.join(' | ')}</code>
          </>
        )}
        {r.consoleErrors && r.consoleErrors.length > 0 && (
          <>
            <span className="muted">Console Error:</span>
            <code style={{ color: '#fca5a5', wordBreak: 'break-all' }}>{r.consoleErrors.join(' | ')}</code>
          </>
        )}
      </div>
    </details>
  );
}
