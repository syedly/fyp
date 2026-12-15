import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { apiJSON, friendlyError, startCheckout } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { EmptyState, ErrorState, LoadingState, PageNav } from '../components/ui';

function ProductCard({ product, onError }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [buying, setBuying] = useState(false);

  async function buy() {
    if (!user) return navigate('/login');
    setBuying(true);
    try {
      await startCheckout(product._id);
    } catch (err) {
      onError(friendlyError(err));
    } finally {
      setBuying(false);
    }
  }

  return (
    <article className="feham-card p-5 flex flex-col gap-3 h-full">
      <div>
        <span className="feham-chip">{product.type}</span>
        <h3 className="font-semibold text-lg mt-2 text-gray-700">{product.title}</h3>
        {product.description && <p className="text-gray-500 text-sm mt-1">{product.description}</p>}
      </div>
      <div className="flex justify-between items-center mt-auto gap-3 pt-2">
        <span className="font-display text-2xl font-bold text-emerald-700">
          ${(product.priceCents / 100).toFixed(2)}
        </span>
        <button type="button" onClick={buy} className="feham-btn text-sm px-4 py-2" disabled={buying}>
          {buying ? 'Opening…' : 'Buy now'}
        </button>
      </div>
    </article>
  );
}

export default function Marketplace() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiJSON(`/marketplace/products?search=${encodeURIComponent(search)}`)
      .then(d => setProducts(d.products || []))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [search]);

  return (
    <div className="feham-shell">
      <PageNav title="Marketplace">
        <Link to="/purchases" className="feham-nav-link">My purchases</Link>
      </PageNav>

      <div className="feham-page" data-enter>
        <div className="feham-hero">
          <span className="feham-kicker">Store</span>
          <h1 className="feham-title">Marketplace</h1>
          <p className="feham-subtitle">Buy course access and study materials. Demo checkout works without a real card.</p>
        </div>

        <label className="relative block mb-6">
          <span className="sr-only">Search products</span>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
          <input
            className="feham-field !pl-10"
            placeholder="Search products…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>

        <ErrorState message={error} />

        {loading ? (
          <LoadingState text="Loading products…" />
        ) : products.length === 0 ? (
          <EmptyState title="No products found">Try another search, or check back later.</EmptyState>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {products.map(p => <ProductCard key={p._id} product={p} onError={setError} />)}
          </div>
        )}
      </div>
    </div>
  );
}
