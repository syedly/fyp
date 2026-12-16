/** Library for students and teachers: search the catalogue, see own loans, due dates and fines. */
import { useCallback, useEffect, useState } from 'react';
import RoleLayout from '../../components/comm/RoleLayout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui';
import { friendlyError } from '../../lib/api';
import * as ums from '../../lib/umsStore';

export default function LibraryPage() {
  const [mine, setMine] = useState(null);
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { ums.myLoans().then(setMine).catch((e) => setErr(friendlyError(e))); }, []);
  const search = useCallback(() => ums.books({ q }).then(setCat).catch((e) => setErr(friendlyError(e))), [q]);
  useEffect(() => { const t = setTimeout(search, 250); return () => clearTimeout(t); }, [search]);

  return (
    <RoleLayout title="Library" subtitle={mine ? `Loans last ${mine.rules.loanDays} days; late returns cost ${ums.rs(mine.rules.finePerDay)} a day. You can borrow up to ${mine.rules.maxBooks} books.` : 'Your loans and the catalogue.'}>
      <ErrorState message={err} />
      {!mine ? <LoadingState /> : (
        <>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="feham-stat"><p className="feham-stat-value">{mine.totals.onLoan}</p><p className="feham-stat-label">On loan</p></div>
            <div className="feham-stat"><p className={`feham-stat-value ${mine.totals.overdue ? 'text-red-700' : ''}`}>{mine.totals.overdue}</p><p className="feham-stat-label">Overdue</p></div>
            <div className="feham-stat"><p className={`feham-stat-value ${mine.totals.unpaidFines ? 'text-red-700' : ''}`}>{ums.rs(mine.totals.unpaidFines)}</p><p className="feham-stat-label">Fines due</p></div>
          </div>
          <h3 className="font-display font-bold text-lg text-gray-700 mb-2">My loans</h3>
          {mine.items.length === 0 ? <EmptyState title="You have no loans" /> : (
            <div className="feham-card p-4 overflow-x-auto mb-6">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Book</th><th>Issued</th><th>Due</th><th>Returned</th><th>Fine</th></tr></thead>
                <tbody>{mine.items.map((i) => (
                  <tr key={i._id} className="border-b">
                    <td className="py-2">{i.bookId?.title}<div className="text-xs text-gray-400">{i.bookId?.author}</div></td>
                    <td>{ums.day(i.issuedAt)}</td>
                    <td className={i.overdue ? 'text-red-700 font-semibold' : ''}>{ums.day(i.dueAt)}{i.overdue ? ` (${i.daysLate} d late)` : ''}</td>
                    <td>{ums.day(i.returnedAt)}</td>
                    <td>{i.currentFine ? `${ums.rs(i.currentFine)} · ${i.status === 'Issued' ? 'running' : i.fineStatus}` : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      <h3 className="font-display font-bold text-lg text-gray-700 mb-2">Catalogue</h3>
      <input className="feham-field max-w-md mb-3" placeholder="Search title, author or ISBN" value={q} onChange={(e) => setQ(e.target.value)} />
      {!cat ? <LoadingState /> : cat.items.length === 0 ? <EmptyState title="No books found" /> : (
        <ul className="grid sm:grid-cols-2 gap-3">
          {cat.items.map((b) => (
            <li key={b._id} className="feham-card p-3">
              <p className="font-medium text-gray-800">{b.title}</p>
              <p className="text-xs text-gray-500">{b.author}{b.year ? ` · ${b.year}` : ''} · {b.category}{b.shelf ? ` · shelf ${b.shelf}` : ''}</p>
              <p className={`text-xs mt-1 font-semibold ${b.available ? 'text-emerald-700' : 'text-red-700'}`}>{b.available ? `${b.available} available` : 'All copies on loan'}</p>
            </li>
          ))}
        </ul>
      )}
    </RoleLayout>
  );
}
