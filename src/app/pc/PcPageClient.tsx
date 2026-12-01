'use client';

import dynamic from 'next/dynamic';

const PcModule = dynamic(() => import('./PcModule'), {
  ssr: false,
  loading: () => (
    <div suppressHydrationWarning className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-600">
      Cargando módulo PC…
    </div>
  ),
});

export default function PcPageClient() {
  return <PcModule />;
}
