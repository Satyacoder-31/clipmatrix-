import React, { Suspense } from 'react';
import BrandClipAnalyticsClient from '@/components/BrandClipAnalyticsClient';

export default function BrandClipperAccountsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400 font-mono">Loading clipper accounts...</div>}>
      <BrandClipAnalyticsClient defaultTab="accounts" />
    </Suspense>
  );
}
