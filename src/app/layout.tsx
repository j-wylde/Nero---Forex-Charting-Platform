import '@fontsource-variable/ibm-plex-sans';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/Providers';

export const metadata: Metadata = {
  title: { default: 'ChartingPips', template: '%s · ChartingPips' },
  description: 'Charting and technical analysis for forex, metals, indices, crypto and stocks.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

/** Applies the saved theme before first paint. */
const themeScript = `try{var s=JSON.parse(localStorage.getItem('forexcharts.workspace'));document.documentElement.dataset.theme=s&&s.state.theme==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
