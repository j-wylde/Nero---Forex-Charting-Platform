'use client';

import dynamic from 'next/dynamic';

const Terminal = dynamic(() => import('./Terminal').then((m) => m.Terminal), {
  ssr: false,
  loading: () => <div className="grid h-dvh place-items-center text-mute">Loading workspace…</div>,
});

export function TerminalLoader() {
  return <Terminal />;
}
