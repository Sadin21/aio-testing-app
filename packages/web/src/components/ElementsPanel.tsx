import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, AlertTriangle, RefreshCw } from 'lucide-react';
import type { TestCase } from '../types';

interface ElementItem {
  id: string;
  testCaseId: string;
  scenarioCode: string;
  testCaseName: string;
  name: string;
  tagName?: string;
  selectors?: { primary?: string; aria?: string; css?: string; xpath?: string };
  primarySelector: string;
  duplicateCount: number;
}

interface DuplicateEntry {
  selector: string;
  count: number;
  usages: Array<{ testCaseId: string; scenarioCode: string; elementName: string }>;
}

interface Props {
  projectId: string;
  testCases: TestCase[];
  authHeaders: Record<string, string>;
  onChanged: () => void;
}

export function ElementsPanel({ projectId, testCases, authHeaders, onChanged }: Props) {
  const [elements, setElements] = useState<ElementItem[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateEntry[]>([]);
  const [name, setName] = useState('');
  const [tagName, setTagName] = useState('button');
  const [selector, setSelector] = useState('');
  const [testCaseId, setTestCaseId] = useState(testCases[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectId}/elements`, { headers: authHeaders });
      const data = (await res.json()) as {
        success?: boolean;
        elements?: ElementItem[];
        duplicates?: DuplicateEntry[];
      };
      if (data.success) {
        setElements(data.elements || []);
        setDuplicates(data.duplicates || []);
      }
    } catch {
      setErr('Gagal memuat Element Repository');
    }
  }, [projectId, authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!testCaseId && testCases[0]?.id) {
      setTestCaseId(testCases[0].id);
    }
  }, [testCases, testCaseId]);

  const handleAdd = async () => {
    if (!name.trim() || !selector.trim()) return;
    setErr(null);
    const res = await fetch(`/api/projects/${projectId}/elements`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        testCaseId: testCaseId || testCases[0]?.id,
        name: name.trim(),
        tagName: tagName.trim() || undefined,
        selectors: { primary: selector.trim(), css: selector.trim() }
      })
    });
    const data = (await res.json()) as { success?: boolean; error?: string };
    if (!data.success) {
      setErr(data.error || 'Gagal menambahkan elemen');
      return;
    }
    setName('');
    setSelector('');
    await load();
    onChanged();
  };

  const handleDelete = async (elId: string) => {
    await fetch(`/api/projects/${projectId}/elements/${elId}`, {
      method: 'DELETE',
      headers: authHeaders
    });
    await load();
    onChanged();
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <h3>Element Repository ({elements.length})</h3>
        <button className="btn" onClick={() => void load()}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {err && <div className="error-text" style={{ marginBottom: 8 }}>{err}</div>}

      {duplicates.length > 0 && (
        <div className="mb-4 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] p-3">
          <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--warn)]">
            <AlertTriangle size={14} /> Deteksi Duplikat Selector ({duplicates.length})
          </div>
          <ul className="mt-1.5 mb-0 list-disc pl-5 text-[11.5px] text-[var(--text-secondary)]">
            {duplicates.map((d) => (
              <li key={d.selector} className="mb-1">
                <code className="font-mono text-[var(--info)]">{d.selector}</code> — dipakai{' '}
                <strong>{d.count}x</strong> (
                {d.usages.map((u) => `${u.scenarioCode}: ${u.elementName}`).join(', ')})
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="form-row flex-wrap">
        <select
          className="!w-[200px]"
          value={testCaseId}
          onChange={(e) => setTestCaseId(e.target.value)}
        >
          {testCases.map((tc) => (
            <option key={tc.id} value={tc.id}>
              {tc.scenarioCode}: {tc.name}
            </option>
          ))}
        </select>
        <input
          className="min-w-[140px] flex-1"
          placeholder="Nama elemen (mis. Tombol Login)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          className="!w-[96px]"
          placeholder="Tag"
          value={tagName}
          onChange={(e) => setTagName(e.target.value)}
        />
        <input
          className="min-w-[180px] flex-[1.5]"
          placeholder="Selector utama (CSS / ARIA / XPath)"
          value={selector}
          onChange={(e) => setSelector(e.target.value)}
        />
        <button className="btn primary" disabled={testCases.length === 0} onClick={() => void handleAdd()}>
          <Plus size={14} /> Tambah
        </button>
      </div>

      {elements.length === 0 ? (
        <p className="muted">Belum ada elemen tersimpan di repository. Tambahkan elemen di atas.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="table">
            <thead>
              <tr>
                <th>Nama</th>
                <th>Tag</th>
                <th>Test Case</th>
                <th>Selector Utama</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {elements.map((el) => (
                <tr key={el.id}>
                  <td className="font-medium">{el.name}</td>
                  <td>
                    <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px]">
                      {el.tagName || '-'}
                    </code>
                  </td>
                  <td className="text-[var(--text-secondary)]">{el.scenarioCode}</td>
                  <td>
                    <code className="font-mono text-[11.5px] text-[var(--info)]">
                      {el.primarySelector || '-'}
                    </code>
                  </td>
                  <td>
                    {el.duplicateCount > 1 ? (
                      <span className="pill-warn">Duplikat ({el.duplicateCount}x)</span>
                    ) : (
                      <span className="pill-passed">Unik</span>
                    )}
                  </td>
                  <td>
                    <button className="icon-btn" title="Hapus elemen" onClick={() => void handleDelete(el.id)}>
                      <Trash2 size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
