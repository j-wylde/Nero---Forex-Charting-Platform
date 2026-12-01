'use client';

import dynamic from 'next/dynamic';
import { Splash } from './Splash';

const Terminal = dynamic(() => import('./Terminal').then((m) => m.Terminal), {
  ssr: false,
  loading: () => <Splash />,
});

export function TerminalLoader() {
  return <Terminal />;
}
