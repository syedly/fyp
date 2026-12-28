import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ExternalLink, Loader2 } from 'lucide-react';
import { apiDownload, friendlyError } from '../lib/api';

const REPORT_LINK = /\/admin\/people\/report\/([a-f0-9]{24})/g;

// Person ids of the admin reports a reply links to, in order, without repeats.
export function reportIdsIn(text) {
  return [...new Set([...String(text || '').matchAll(REPORT_LINK)].map((m) => m[1]))].slice(0, 5);
}

/**
 * Under an admin reply that links a person's report: download the PDF right here (the request carries the admin's
 * sign-in, so a plain link could not) or open the full report page. The server checks the permission again.
 */
export default function ChatReportActions({ text }) {
  const ids = reportIdsIn(text);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!ids.length) return null;

  const download = async (id) => {
    setBusy(id);
    setError('');
    try {
      await apiDownload(`/admin-ai/people/${id}/pdf`, 'feham-record.pdf');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="feham-ai-report">
      {ids.map((id, i) => (
        <div key={id} className="feham-ai-report-row">
          <span className="feham-ai-report-label">{ids.length > 1 ? `Report ${i + 1}` : 'Record report'}</span>
          <button type="button" className="feham-ai-report-btn is-primary" onClick={() => void download(id)} disabled={busy === id}>
            {busy === id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {busy === id ? 'Preparing…' : 'Download PDF'}
          </button>
          <Link to={`/admin/people/report/${id}`} className="feham-ai-report-btn">
            <ExternalLink size={14} /> Open report
          </Link>
        </div>
      ))}
      {error && <p role="alert" className="feham-ai-report-error">{error}</p>}
    </div>
  );
}
