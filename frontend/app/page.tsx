'use client';

import { Suspense } from 'react';
import Home from '@/components/Home/Home.component';

export default function Page() {
  return (
    <Suspense fallback={<div>Betöltés…</div>}>
      <Home />
    </Suspense>
  );
}
