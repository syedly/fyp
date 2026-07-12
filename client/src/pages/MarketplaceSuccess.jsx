import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { apiJSON } from '../lib/api';

export default function MarketplaceSuccess() {
  const [searchParams] = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const [status, setStatus] = useState('processing');

  useEffect(() => {
    const poll = setInterval(async () => {
      try {
        const { purchases } = await apiJSON('/payments/my-purchases');
        const match = purchases.find(p => p.stripeCheckoutSessionId === sessionId);
        if (match?.status === 'completed') {
          setStatus('completed');
          clearInterval(poll);
        }
      } catch {}
    }, 2000);
    return () => clearInterval(poll);
  }, [sessionId]);

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="bg-white rounded-xl shadow p-8 text-center max-w-sm w-full">
        {status === 'processing' ? (
          <>
            <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
            <p className="font-semibold text-lg">Processing payment...</p>
            <p className="text-gray-500 text-sm mt-2">This may take a few seconds.</p>
          </>
        ) : (
          <>
            <p className="text-green-600 text-5xl mb-4">✓</p>
            <p className="font-bold text-xl">Purchase Complete!</p>
            <p className="text-gray-500 text-sm mt-2 mb-6">Your purchase has been confirmed.</p>
            <Link to="/dashboard" className="bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700">
              Go to Dashboard
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
