import React from 'react';
import { Link } from 'react-router-dom';

export default function MarketplaceCancelled() {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center">
      <div className="bg-white rounded-xl shadow p-8 text-center max-w-sm w-full">
        <p className="text-gray-400 text-5xl mb-4">✕</p>
        <p className="font-bold text-xl">Payment Cancelled</p>
        <p className="text-gray-500 text-sm mt-2 mb-6">Your payment was not completed.</p>
        <Link to="/marketplace" className="bg-blue-600 text-white px-6 py-2 rounded hover:bg-blue-700">
          Back to Marketplace
        </Link>
      </div>
    </div>
  );
}
