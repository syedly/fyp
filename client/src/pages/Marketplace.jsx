import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiJSON, friendlyError, startCheckout } from '../lib/api';
import { useAuth } from '../context/AuthContext';

function ProductCard({ product, onError }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  async function buy() {
    if (!user) return navigate('/login'); // the marketplace is public, buying needs an account
    try { await startCheckout(product._id); }
    catch (err) { onError(friendlyError(err)); }
  }

  return (
    <div className="bg-white rounded-xl shadow p-5 flex flex-col gap-3">
      <div>
        <span className="text-xs text-blue-600 bg-blue-50 px-2 py-0.5 rounded">{product.type}</span>
        <h3 className="font-semibold text-lg mt-1">{product.title}</h3>
        {product.description && <p className="text-gray-500 text-sm">{product.description}</p>}
      </div>
      <div className="flex justify-between items-center mt-auto">
        <span className="text-2xl font-bold text-green-600">${(product.priceCents / 100).toFixed(2)}</span>
        <button onClick={buy} className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 text-sm">
          Buy Now
        </button>
      </div>
    </div>
  );
}

export default function Marketplace() {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiJSON(`/marketplace/products?search=${encodeURIComponent(search)}`)
      .then(d => setProducts(d.products))
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [search]);

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white shadow px-6 py-3 flex justify-between items-center">
        <Link to="/dashboard" className="font-bold text-blue-700">← Dashboard</Link>
        <div className="flex gap-4 items-center">
          <Link to="/purchases" className="text-gray-600 hover:text-blue-600">My purchases</Link>
          <span className="font-semibold text-gray-700">Marketplace</span>
        </div>
      </nav>
      <div className="max-w-4xl mx-auto p-6">
        <div className="mb-6">
          <input className="w-full border rounded px-4 py-2" placeholder="Search products..."
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        {error && <p className="text-red-500 mb-4">{error}</p>}
        {loading ? <p>Loading...</p> : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {products.map(p => <ProductCard key={p._id} product={p} onError={setError} />)}
            {products.length === 0 && <p className="text-gray-500 col-span-3 text-center py-8">No products found.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
