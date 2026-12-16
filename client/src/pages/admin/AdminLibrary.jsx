/** Library office: catalogue, issue / return, overdue loans and fines. */
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookPlus, Download, RotateCcw, Undo2 } from 'lucide-react';
import { AcademicShell, DataTable, Field, FormActions, FormGrid, Modal, PageHead, RowActions, Toast, useFlash } from '../../components/admin/AcademicUI';
import { ErrorState } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';

function BookForm({ item, onClose, onSaved }) {
  const [f, setF] = useState(() => ({ accessionNo: '', isbn: '', title: '', author: '', publisher: '', year: '', category: 'General', shelf: '', copies: 1, ...(item || {}) }));
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    const b = { accessionNo: f.accessionNo, isbn: f.isbn, title: f.title, author: f.author, publisher: f.publisher, category: f.category, shelf: f.shelf, copies: Number(f.copies), ...(f.year ? { year: Number(f.year) } : {}) };
    try { if (item) { delete b.accessionNo; await ums.updateBook(item._id, b); } else await ums.createBook(b); onSaved(item ? 'Book updated' : 'Book added'); } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title={item ? 'Edit book' : 'Add a book'} onClose={onClose} wide>
      <form onSubmit={save}>
        <FormGrid>
          <Field label="Accession no." required><input className="feham-field" required disabled={!!item} value={f.accessionNo} onChange={set('accessionNo')} /></Field>
          <Field label="ISBN"><input className="feham-field" value={f.isbn} onChange={set('isbn')} /></Field>
          <Field label="Title" required className="sm:col-span-2"><input className="feham-field" required value={f.title} onChange={set('title')} /></Field>
          <Field label="Author"><input className="feham-field" value={f.author} onChange={set('author')} /></Field>
          <Field label="Publisher"><input className="feham-field" value={f.publisher} onChange={set('publisher')} /></Field>
          <Field label="Year"><input type="number" className="feham-field" value={f.year} onChange={set('year')} /></Field>
          <Field label="Category"><input className="feham-field" value={f.category} onChange={set('category')} /></Field>
          <Field label="Shelf"><input className="feham-field" value={f.shelf} onChange={set('shelf')} /></Field>
          <Field label="Copies" required><input type="number" min="0" className="feham-field" required value={f.copies} onChange={set('copies')} /></Field>
        </FormGrid>
        <ErrorState message={err} />
        <FormActions onCancel={onClose} saving={saving} />
      </form>
    </Modal>
  );
}

function IssueForm({ book, onClose, onSaved }) {
  const [q, setQ] = useState('');
  const [members, setMembers] = useState([]);
  const [userId, setUserId] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { const t = setTimeout(() => { if (q.trim()) ums.libraryMembers(q).then((d) => setMembers(d.items)).catch(() => {}); }, 250); return () => clearTimeout(t); }, [q]);
  async function save(e) {
    e.preventDefault();
    setSaving(true); setErr('');
    try { const r = await ums.issueBook({ bookId: book._id, userId }); onSaved(`Issued — due ${ums.day(r.item.dueAt)}`); } catch (e2) { setErr(friendlyError(e2)); } finally { setSaving(false); }
  }
  return (
    <Modal title={`Issue: ${book.title}`} subtitle={`${book.available} of ${book.copies} available`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <input className="feham-field" placeholder="Search student or teacher by name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="feham-field" required value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Member">
          <option value="">{members.length ? 'Choose a member' : 'Type to search'}</option>
          {members.map((m) => <option key={m._id} value={m._id}>{m.name} · {m.role} · {m.email}</option>)}
        </select>
        <ErrorState message={err} />
        <FormActions onCancel={onClose} saving={saving} submitLabel="Issue" />
      </form>
    </Modal>
  );
}

export default function AdminLibraryPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'catalogue';
  const [summary, setSummary] = useState(null);
  const [bookData, setBookData] = useState(null);
  const [loanData, setLoanData] = useState(null);
  const [q, setQ] = useState('');
  const [loanFilter, setLoanFilter] = useState({ status: 'Issued', fine: '', q: '' });
  const [editing, setEditing] = useState(null);
  const [issuing, setIssuing] = useState(null);
  const [err, setErr] = useState('');
  const { toast, flash } = useFlash();
  const manageBooks = can('library.books.manage');
  const manageIssues = can('library.issue.manage');
  const manageFines = can('library.fines.manage');

  const loadSummary = useCallback(() => ums.librarySummary().then(setSummary).catch(() => {}), []);
  const loadBooks = useCallback(() => ums.books({ q }).then(setBookData).catch((e) => setErr(friendlyError(e))), [q]);
  const loadLoans = useCallback(() => ums.loans(loanFilter).then(setLoanData).catch((e) => setErr(friendlyError(e))), [loanFilter]);
  useEffect(() => { loadSummary(); }, [loadSummary]);
  useEffect(() => { const t = setTimeout(loadBooks, 200); return () => clearTimeout(t); }, [loadBooks]);
  useEffect(() => { if (tab === 'loans') { const t = setTimeout(loadLoans, 200); return () => clearTimeout(t); } return undefined; }, [tab, loadLoans]);
  const refresh = (m) => { flash(m); loadSummary(); loadBooks(); if (tab === 'loans') loadLoans(); };
  const act = (fn, m) => fn().then(() => refresh(m)).catch((e) => setErr(friendlyError(e)));

  const bookCols = [
    { key: 'accessionNo', label: 'Acc. no.' },
    { key: 'title', label: 'Title', render: (b) => <span>{b.title}<span className="block text-xs text-gray-500">{b.author}{b.year ? ` · ${b.year}` : ''}</span></span> },
    { key: 'category', label: 'Category' },
    { key: 'shelf', label: 'Shelf' },
    { key: 'available', label: 'Available', render: (b) => <span className={b.available ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>{b.available} / {b.copies}</span> },
    { key: 'actions', label: '', render: (b) => (
      <RowActions>
        {manageIssues && <button type="button" className="tdash-btn-ghost text-xs" disabled={!b.available} onClick={() => setIssuing(b)}>Issue</button>}
        {manageBooks && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => setEditing(b)}>Edit</button>}
        {manageBooks && <button type="button" className="tdash-btn-ghost text-xs text-red-700" onClick={() => window.confirm(`Delete "${b.title}"?`) && act(() => ums.deleteBook(b._id), 'Book deleted')}>Delete</button>}
      </RowActions>
    ) },
  ];
  const loanCols = [
    { key: 'book', label: 'Book', render: (i) => <span>{i.bookId?.title}<span className="block text-xs text-gray-500">{i.bookId?.accessionNo}</span></span> },
    { key: 'member', label: 'Member', render: (i) => <span>{i.userId?.name}<span className="block text-xs text-gray-500">{i.userId?.role} · {i.userId?.email}</span></span> },
    { key: 'issuedAt', label: 'Issued', render: (i) => ums.day(i.issuedAt) },
    { key: 'dueAt', label: 'Due', render: (i) => <span className={i.overdue ? 'text-red-700 font-semibold' : ''}>{ums.day(i.dueAt)}{i.overdue ? ` (${i.daysLate} d late)` : ''}</span> },
    { key: 'returnedAt', label: 'Returned', render: (i) => ums.day(i.returnedAt) },
    { key: 'fine', label: 'Fine', render: (i) => (i.currentFine ? <span>{ums.rs(i.currentFine)}<span className="block text-xs text-gray-500">{i.status === 'Issued' ? 'running' : i.fineStatus}</span></span> : '—') },
    { key: 'actions', label: '', render: (i) => (
      <RowActions>
        {manageIssues && i.status === 'Issued' && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => act(() => ums.returnBook(i._id), 'Book returned')}><Undo2 className="w-3.5 h-3.5" /> Return</button>}
        {manageFines && i.fineStatus === 'Unpaid' && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => act(() => ums.settleFine(i._id, 'pay'), 'Fine paid')}>Fine paid</button>}
        {manageFines && i.fineStatus === 'Unpaid' && <button type="button" className="tdash-btn-ghost text-xs" onClick={() => act(() => ums.settleFine(i._id, 'waive'), 'Fine waived')}>Waive</button>}
      </RowActions>
    ) },
  ];

  return (
    <AcademicShell>
      <PageHead title="Library" subtitle={summary ? `Loan ${summary.rules.loanDays} days · fine ${ums.rs(summary.rules.finePerDay)}/day · up to ${summary.rules.maxBooks} books per member (System Settings)` : 'Catalogue, loans and fines.'}
        actions={manageBooks && <button type="button" className="tdash-btn-primary" onClick={() => setEditing('new')}><BookPlus className="w-4 h-4" /> Add book</button>} />
      <Toast message={toast} />
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-4">
          {[['Titles', summary.titles], ['Copies', `${summary.available} / ${summary.copies} in`], ['On loan', summary.issued], ['Overdue', summary.overdue], ['Unpaid fines', ums.rs(summary.unpaidFines + summary.runningFines)]].map(([k, v]) => (
            <div key={k} className="tdash-card"><p className="text-xs text-gray-500">{k}</p><p className="text-xl font-bold">{v}</p></div>
          ))}
        </div>
      )}
      <div className="feham-tabs mb-4" role="tablist">
        {[['catalogue', 'Catalogue'], ['loans', 'Loans & fines']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="feham-tab" onClick={() => setParams(k === 'catalogue' ? {} : { tab: k })}>{l}</button>)}
      </div>
      <ErrorState message={err} />
      {tab === 'catalogue' ? (
        <>
          <input className="feham-field max-w-md mb-3" placeholder="Search title, author, ISBN, accession no." value={q} onChange={(e) => setQ(e.target.value)} />
          <DataTable columns={bookCols} rows={bookData?.items} loading={!bookData && !err} />
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mb-3">
            <select className="feham-field max-w-[12rem]" value={loanFilter.status} onChange={(e) => setLoanFilter((f) => ({ ...f, status: e.target.value }))} aria-label="Loan status">
              <option value="">All loans</option><option value="Issued">On loan</option><option value="Overdue">Overdue</option><option value="Returned">Returned</option>
            </select>
            <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={loanFilter.fine === 'Unpaid'} onChange={(e) => setLoanFilter((f) => ({ ...f, fine: e.target.checked ? 'Unpaid' : '' }))} /> Unpaid fines only</label>
            <input className="feham-field max-w-xs" placeholder="Member or title" value={loanFilter.q} onChange={(e) => setLoanFilter((f) => ({ ...f, q: e.target.value }))} />
            <button type="button" className="tdash-btn-ghost" onClick={loadLoans}><RotateCcw className="w-4 h-4" /></button>
            <button type="button" className="tdash-btn-ghost" onClick={() => ums.exportLoans(loanFilter).catch((e) => setErr(friendlyError(e)))}><Download className="w-4 h-4" /> CSV</button>
          </div>
          <DataTable columns={loanCols} rows={loanData?.items} loading={!loanData && !err} />
        </>
      )}
      {editing && <BookForm item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); refresh(m); }} />}
      {issuing && <IssueForm book={issuing} onClose={() => setIssuing(null)} onSaved={(m) => { setIssuing(null); refresh(m); }} />}
    </AcademicShell>
  );
}
