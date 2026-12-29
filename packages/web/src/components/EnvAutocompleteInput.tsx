import React, { useMemo, useState } from 'react';

interface Props {
  value: string;
  placeholder?: string;
  env: Record<string, string>;
  onChange: (nextValue: string) => void;
}

export function EnvAutocompleteInput({ value, placeholder, env, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const envEntries = useMemo(() => Object.entries(env || {}), [env]);

  // Detect trailing open `{{query`
  const openMatch = /\{\{([A-Za-z0-9_.-]*)$/.exec(value || '');
  const query = openMatch ? openMatch[1].toLowerCase() : '';
  const showDropdown = open && Boolean(openMatch) && envEntries.length > 0;

  const filtered = useMemo(() => {
    if (!query) return envEntries;
    return envEntries.filter(([k]) => k.toLowerCase().includes(query));
  }, [envEntries, query]);

  const status = useMemo<'valid' | 'missing' | null>(() => {
    const matches = Array.from((value || '').matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g));
    if (matches.length === 0) return null;
    const allOk = matches.every(
      (m) => Object.prototype.hasOwnProperty.call(env || {}, m[1]) && env[m[1]] !== ''
    );
    return allOk ? 'valid' : 'missing';
  }, [value, env]);

  const pickKey = (key: string) => {
    const next = (value || '').replace(/\{\{([A-Za-z0-9_.-]*)$/, `{{${key}}}`);
    onChange(next);
    setOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      pickKey(filtered[Math.min(activeIndex, filtered.length - 1)][0]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <input
        placeholder={placeholder}
        value={value}
        className={
          status === 'valid'
            ? '!border-[var(--success-solid)] !font-mono !text-[var(--success)]'
            : status === 'missing'
              ? '!border-[var(--danger-solid)] !font-mono !text-[var(--danger)]'
              : undefined
        }
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 140)}
        onKeyDown={handleKeyDown}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActiveIndex(0);
        }}
      />

      {showDropdown && filtered.length > 0 && (
        <div
          className="absolute top-[calc(100%+4px)] left-0 z-50 max-h-[240px] min-w-[260px] max-w-[360px] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-1"
          style={{ boxShadow: 'var(--shadow-popover)' }}
        >
          {filtered.map(([k, v], idx) => {
            const isSecret = /pass|secret|token|key|pin/i.test(k);
            const preview = isSecret ? '••••••' : String(v || '').slice(0, 36);
            const isActive = idx === activeIndex;
            return (
              <div
                key={k}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pickKey(k);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className={`flex cursor-pointer items-start gap-2 rounded-lg px-2.5 py-1.5 transition-colors ${
                  isActive ? 'bg-[var(--bg-subtle)]' : 'bg-transparent'
                }`}
              >
                <span className="mt-0.5 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded bg-[var(--success-bg)] text-[10px] font-bold text-[var(--success)] border border-[var(--success-border)]">
                  E
                </span>
                <div className="min-w-0">
                  <div className="font-mono text-[12px] font-semibold text-[var(--text-primary)]">
                    {k}
                  </div>
                  {preview && (
                    <div className="truncate text-[11px] text-[var(--text-muted)]">
                      {preview}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
