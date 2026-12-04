import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Download, Loader2 } from 'lucide-react';
import { apiDownload, apiJSON, friendlyError, formatPrice } from '../lib/api';
import { EmptyState, ErrorState, LoadingState, PageNav, formatDate } from '../components/ui';

const TYPE_LABELS = { textbook: 'Textbook', 'digital-guide': 'Digital guide', 'course-access': 'Course access' };

export default function MyPurchases() {
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(null);

  function load() {
    setLoading(true);
    setError('');
    apiJSON('/payments/my-purchases')
      .then(d => setPurchases(d.purchases.filter(p => p.status === 'completed' && p.productId)))
      .catch(err => setError(friendlyError(err)))
      .finally(() => setLoading(false));
  }
  useEffect(load, []);

  async function download(product) {
    setDownloading(product._id);
    setError('');
    try { await apiDownload(`/marketplace/products/${product._id}/download`, `${product.title}.pdf`); }
    catch (err) { setError(friendlyError(err)); }
    finally { setDownloading(null); }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav>
        <Link to="/marketplace" className="text-gray-600 hover:text-blue-600">Marketplace</Link>
      </PageNav>
      <div className="max-w-3xl mx-auto p-6">
        <h2 className="text-2xl font-bold mb-6">My purchases</h2>
        <ErrorState message={error} onRetry={purchases.length ? undefined : load} />
        {loading ? <LoadingState text="Loading purchases..." /> : purchases.length === 0 && !error ? (
          <div className="bg-white rounded-xl shadow">
            <EmptyState>You haven't bought anything yet. Visit the <Link to="/marketplace" className="text-blue-600 hover:underline">Marketplace</Link>.</EmptyState>
          </div>
        ) : (
          <div className="grid gap-3">
            {purchases.map(p => {
              const product = p.productId;
              return (
                <div key={p._id} className="bg-white rounded-xl shadow p-5 flex flex-wrap justify-between items-center gap-3">
                  <div>
                    <span className="text-xs text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{TYPE_LABELS[product.type] || product.type}</span>
                    <h3 className="font-semibold mt-1">{product.title}</h3>
                    <p className="text-gray-500 text-sm">{formatPrice(p.amountPaidCents, product.currency)} · bought {formatDate(p.createdAt)}</p>
                  </div>
                  {product.type === 'course-access' ? (
                    <Link to={`/courses/${product.courseAccessGranted}`} className="inline-flex items-center gap-2 bg-blue-50 text-blue-700 px-4 py-2 rounded hover:bg-blue-100">
                      <BookOpen className="w-4 h-4" /> Open course
                    </Link>
                  ) : (
                    <button onClick={() => download(product)} disabled={downloading === product._id}
                      className="inline-flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 disabled:opacity-50">
                      {downloading === product._id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Download
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
