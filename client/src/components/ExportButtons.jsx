/** CSV and Excel (.xlsx) download buttons side by side (spec v2 Phase 14). onExport(type) receives 'csv' or 'xlsx'. */
import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';

export default function ExportButtons({ onExport, pdf = null, className = '' }) {
  const [busy, setBusy] = useState('');
  const run = async (type, fn) => {
    setBusy(type);
    try { await fn(type); } finally { setBusy(''); }
  };
  return (
    <span className={`inline-flex flex-wrap gap-2 ${className}`}>
      <button type="button" className="tdash-btn-ghost" disabled={!!busy} onClick={() => run('xlsx', onExport)} title="Download as an Excel workbook">
        <FileSpreadsheet className="w-4 h-4" /> {busy === 'xlsx' ? 'Preparing…' : 'Excel'}
      </button>
      <button type="button" className="tdash-btn-ghost" disabled={!!busy} onClick={() => run('csv', onExport)} title="Download as CSV">
        <Download className="w-4 h-4" /> {busy === 'csv' ? 'Preparing…' : 'CSV'}
      </button>
      {pdf && (
        <button type="button" className="tdash-btn-ghost" disabled={!!busy} onClick={() => run('pdf', pdf)} title="Download as PDF">
          <Download className="w-4 h-4" /> {busy === 'pdf' ? 'Preparing…' : 'PDF'}
        </button>
      )}
    </span>
  );
}
