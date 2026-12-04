import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CreditCard, Loader2 } from 'lucide-react';
import { apiJSON, friendlyError, formatPrice } from '../lib/api';
import { ErrorState, LoadingState, PageNav } from '../components/ui';

// Development-only stand-in for Stripe Checkout (the server enables it only without Stripe keys, never in production).
export default function DemoCheckout() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);

  useEffect(() => {
    apiJSON(`/payments/demo/${sessionId}`)
      .then(d => {
        if (d.session.status === 'completed') navigate(`/marketplace/success?session_id=${sessionId}`, { replace: true });
        else setSession(d.session);
      })
      .catch(err => setError(friendlyError(err)))
      .finally(() => setLoading(false));
  }, [sessionId]);

  async function pay() {
    setPaying(true);
    setError('');
    try {
      await apiJSON(`/payments/demo/${sessionId}/complete`, { method: 'POST' });
      navigate(`/marketplace/success?session_id=${sessionId}`);
    } catch (err) {
      setError(friendlyError(err));
      setPaying(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <PageNav back="/marketplace" backLabel="Marketplace" />
      <div className="max-w-md mx-auto p-6">
        <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-4 mb-6 flex gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Demo payment — no real money is charged</p>
            <p className="text-sm">Stripe isn't set up on this server, so this page stands in for the card payment.</p>
          </div>
        </div>
        <ErrorState message={error} />
        {loading ? <LoadingState text="Loading checkout..." /> : session && (
          <div className="bg-white rounded-xl shadow p-6 space-y-4">
            <div>
              <p className="text-gray-500 text-sm">You are buying</p>
              <p className="text-lg font-semibold">{session.product?.title || 'Product'}</p>
              <p className="text-3xl font-bold text-green-600 mt-2">{formatPrice(session.amountCents, session.product?.currency)}</p>
            </div>
            <div className="flex gap-3">
              <button onClick={pay} disabled={paying}
                className="flex-1 inline-flex items-center justify-center gap-2 bg-green-600 text-white py-2 rounded hover:bg-green-700 disabled:opacity-50">
                {paying ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />} Pay (demo)
              </button>
              <button onClick={() => navigate('/marketplace/cancelled')} disabled={paying}
                className="flex-1 border py-2 rounded hover:bg-gray-50 disabled:opacity-50">
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
