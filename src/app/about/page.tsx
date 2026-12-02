import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'About and licences' };

export default function AboutPage() {
  return (
    <main className="mx-auto max-w-xl space-y-4 p-6">
      <h1 className="text-xl font-semibold">About ChartingPips</h1>
      <p>Prices are for analysis and are not investment advice. Market data comes from the broker named on each chart.</p>
      <section>
        <h2 className="mb-1 font-semibold">Charting library</h2>
        {/* The Apache-2.0 notice that the library requires on a page users can reach. */}
        <p>
          TradingView Lightweight Charts™<br />
          Copyright (c) 2025 TradingView, Inc.{' '}
          <a className="underline" href="https://www.tradingview.com/" target="_blank" rel="noreferrer">https://www.tradingview.com/</a>
        </p>
        <p className="mt-1 text-mute">Licensed under Apache-2.0. ChartingPips is an independent project and is not affiliated with TradingView.</p>
      </section>
      <Link href="/" className="btn">Back to the chart</Link>
    </main>
  );
}
