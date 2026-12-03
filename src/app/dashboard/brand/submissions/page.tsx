import React, { Suspense } from 'react';
import BrandClipAnalyticsClient from '@/components/BrandClipAnalyticsClient';

export default function BrandReviewSubmissionsPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-slate-400 font-mono">Loading social clips...</div>}>
      <BrandClipAnalyticsClient defaultTab="clips" />
    </Suspense>
  );
}
