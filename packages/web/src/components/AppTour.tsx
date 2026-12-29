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
    <div className="fixed inset-0 z-[9999] grid place-items-center bg-black/45 p-4 backdrop-blur-[1px]">
      <div
        className="card w-full max-w-[460px] !p-6"
        style={{ boxShadow: 'var(--shadow-popover)' }}
      >
        <div className="badge mb-3">
          Tour {step + 1} / {TOUR_STEPS.length}
        </div>
        <h3 className="!mb-2 text-[16px] font-semibold text-[var(--text-primary)]">{current.title}</h3>
        <p className="mb-5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          {current.body}
        </p>
        <div className="flex items-center justify-between gap-2">
          <button className="btn" onClick={onClose}>
            Lewati
          </button>
          <div className="flex gap-1.5">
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
