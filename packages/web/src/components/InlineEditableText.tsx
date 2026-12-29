import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';

interface Props {
  value: string;
  onCommit: (nextValue: string) => void | Promise<void>;
  /** Delay in ms after blur before saving to DB. Defaults to 5000ms. */
  blurSaveDelayMs?: number;
  /** Require double-click instead of single-click (useful for inactive selectable rows). */
  editOnDoubleClick?: boolean;
  className?: string;
  inputClassName?: string;
  title?: string;
  placeholder?: string;
  /** Optional prefix rendered before the editable text (not part of the input value). */
  prefix?: React.ReactNode;
}

export function InlineEditableText({
  value,
  onCommit,
  blurSaveDelayMs = 5000,
  editOnDoubleClick = false,
  className = '',
  inputClassName = '',
  title = 'Klik untuk ubah nama',
  placeholder = '',
  prefix
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [pendingValue, setPendingValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const timerRef = useRef<number | null>(null);
  const committedRef = useRef(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    committedRef.current = value;
    if (!editing && pendingValue === null && !saving) {
      setDraft(value);
    }
  }, [value, editing, pendingValue, saving]);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, []);

  const commitNow = async (nextRaw: string) => {
    clearTimers();
    const trimmed = nextRaw.trim();
    if (!trimmed || trimmed === committedRef.current) {
      setPendingValue(null);
      setSaving(false);
      setDraft(committedRef.current);
      return;
    }
    setSaving(true);
    try {
      committedRef.current = trimmed;
      await onCommit(trimmed);
      setPendingValue(null);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  const scheduleCommit = (nextRaw: string) => {
    clearTimers();
    const trimmed = nextRaw.trim();
    if (!trimmed || trimmed === committedRef.current) {
      setPendingValue(null);
      setDraft(committedRef.current);
      return;
    }
    setPendingValue(trimmed);
    timerRef.current = window.setTimeout(() => {
      void commitNow(trimmed);
    }, blurSaveDelayMs);
  };

  const startEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    clearTimers();
    setDraft(pendingValue ?? value);
    setPendingValue(null);
    setSavedFlash(false);
    setEditing(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        placeholder={placeholder}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            setEditing(false);
            void commitNow(draft);
          } else if (e.key === 'Escape') {
            clearTimers();
            setPendingValue(null);
            setDraft(committedRef.current);
            setEditing(false);
          }
        }}
        onBlur={() => {
          setEditing(false);
          scheduleCommit(draft);
        }}
        className={`!h-6 !w-full !min-w-[80px] !rounded-md !px-1.5 !py-0 !text-inherit !font-inherit ${inputClassName}`}
      />
    );
  }

  const isLoading = pendingValue !== null || saving;

  return (
    <span
      className={`inline-flex min-w-0 max-w-full cursor-text items-center gap-1 overflow-hidden rounded px-0.5 transition-colors hover:bg-[var(--bg-subtle)] ${className}`}
      title={
        isLoading
          ? 'Menyimpan perubahan...'
          : editOnDoubleClick
            ? 'Double-click untuk ubah nama'
            : title
      }
      onClick={editOnDoubleClick ? undefined : startEdit}
      onDoubleClick={editOnDoubleClick ? startEdit : undefined}
    >
      {prefix && <span className="min-w-0 truncate">{prefix}</span>}
      <span className="min-w-0 truncate">{pendingValue ?? value}</span>
      {isLoading && (
        <Loader2
          size={12}
          className="shrink-0 animate-spin text-[var(--text-muted)]"
          aria-label="Menyimpan..."
        />
      )}
      {savedFlash && !isLoading && (
        <Check
          size={12}
          className="shrink-0 text-[var(--success)]"
          aria-label="Tersimpan"
        />
      )}
    </span>
  );
}
