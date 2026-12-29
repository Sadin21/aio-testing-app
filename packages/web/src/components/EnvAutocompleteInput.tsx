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
        style={
          status === 'valid'
            ? { borderColor: '#10b981', color: '#6ee7b7', fontFamily: 'ui-monospace, monospace' }
            : status === 'missing'
              ? { borderColor: '#ef4444', color: '#fca5a5', fontFamily: 'ui-monospace, monospace' }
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
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            minWidth: 260,
            maxWidth: 360,
            maxHeight: 240,
            overflowY: 'auto',
            background: '#18181b',
            border: '1px solid #3f3f46',
            borderRadius: 8,
            boxShadow: '0 12px 28px rgba(0,0,0,0.55)',
            zIndex: 50,
            padding: 4
          }}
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
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  padding: '7px 10px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: isActive ? '#27272a' : 'transparent'
                }}
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 4,
                    background: '#065f46',
                    color: '#34d399',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginTop: 1
                  }}
                >
                  E
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#f4f4f5', fontFamily: 'ui-monospace, monospace' }}>
                    {k}
                  </div>
                  {preview && (
                    <div
                      style={{
                        fontSize: 11,
                        color: '#a1a1aa',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap'
                      }}
                    >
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
