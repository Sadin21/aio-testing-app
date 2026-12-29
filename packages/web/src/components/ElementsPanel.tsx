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
        <div
          style={{
            border: '1px solid rgba(245, 158, 11, 0.5)',
            background: 'rgba(245, 158, 11, 0.1)',
            borderRadius: 8,
            padding: 10,
            marginBottom: 14
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, color: '#fcd34d' }}>
            <AlertTriangle size={14} /> Deteksi Duplikat Selector ({duplicates.length})
          </div>
          <ul style={{ margin: '6px 0 0 18px', padding: 0, fontSize: 11 }}>
            {duplicates.map((d) => (
              <li key={d.selector} style={{ marginBottom: 4 }}>
                <code style={{ color: '#7dd3fc' }}>{d.selector}</code> — dipakai{' '}
                <strong>{d.count}x</strong> (
                {d.usages.map((u) => `${u.scenarioCode}: ${u.elementName}`).join(', ')})
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="form-row" style={{ flexWrap: 'wrap' }}>
        <select
          style={{ width: 200 }}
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
          style={{ flex: 1, minWidth: 140 }}
          placeholder="Nama elemen (mis. Tombol Login)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          style={{ width: 90 }}
          placeholder="Tag"
          value={tagName}
          onChange={(e) => setTagName(e.target.value)}
        />
        <input
          style={{ flex: 1.5, minWidth: 180 }}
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
                <td>{el.name}</td>
                <td>
                  <code>{el.tagName || '-'}</code>
                </td>
                <td>{el.scenarioCode}</td>
                <td>
                  <code style={{ color: '#7dd3fc' }}>{el.primarySelector || '-'}</code>
                </td>
                <td>
                  {el.duplicateCount > 1 ? (
                    <span className="badge" style={{ color: '#fcd34d', borderColor: 'rgba(245,158,11,0.6)', background: 'rgba(245,158,11,0.15)' }}>
                      Duplikat ({el.duplicateCount}x)
                    </span>
                  ) : (
                    <span className="muted">Unik</span>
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
      )}
    </div>
  );
}
