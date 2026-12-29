import React, { useState } from 'react';

const TOUR_STEPS = [
  {
    title: '1. Buat Project & Base URL',
    body: 'Mulai dengan membuat project di sidebar kiri dan masukkan Base URL aplikasi target Anda.'
  },
  {
    title: '2. Tambah Test Case & Folder',
    body: 'Buat skenario pengujian di daftar Test Cases. Anda juga bisa mengelompokkannya dengan nested folder & ikon kustom.'
  },
  {
    title: '3. Record atau Susun Step',
    body: 'Klik Record untuk merekam interaksi langsung (tersedia floating toolbar Stop di browser target), atau susun step manual di tab Steps.'
  },
  {
    title: '4. Element Repository & Self-Healing',
    body: 'Kelola selector lintas skenario dan deteksi duplikat di tab Elements. Saat fallback selector dipakai, simpan permanen dalam 1 klik.'
  },
  {
    title: '5. Batch Runner, Scheduler & CI Webhook',
    body: 'Jalankan seluruh test case secara paralel (1x–4x) atau jadwalkan otomatis melalui tab Schedules & CI.'
  },
  {
    title: '6. API Chaining & Multi-Format Export',
    body: 'Uji REST API, ekstrak token ke {{VAR}}, lalu export laporan HTML/SVG, .xlsx binary, TestRail, Markdown, atau CI/CD YAML.'
  }
];

interface Props {
  onClose: () => void;
}

export function AppTour({ onClose }: Props) {
  const [step, setStep] = useState(0);
  const current = TOUR_STEPS[step];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(2, 6, 23, 0.72)',
        zIndex: 9999,
        display: 'grid',
        placeItems: 'center',
        padding: 16
      }}
    >
      <div className="panel" style={{ maxWidth: 460, width: '100%' }}>
        <div className="badge" style={{ marginBottom: 8 }}>
          Tour {step + 1} / {TOUR_STEPS.length}
        </div>
        <h3>{current.title}</h3>
        <p className="muted" style={{ fontSize: 13, lineHeight: 1.6, marginBottom: 16 }}>
          {current.body}
        </p>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <button className="btn" onClick={onClose}>
            Lewati
          </button>
          <div style={{ display: 'flex', gap: 6 }}>
            {step > 0 && (
              <button className="btn" onClick={() => setStep(step - 1)}>
                Kembali
              </button>
            )}
            {step < TOUR_STEPS.length - 1 ? (
              <button className="btn primary" onClick={() => setStep(step + 1)}>
                Lanjut
              </button>
            ) : (
              <button className="btn success" onClick={onClose}>
                Selesai
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
