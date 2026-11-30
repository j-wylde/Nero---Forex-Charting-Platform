'use client';

import { useEffect } from 'react';

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="grid h-dvh place-items-center p-6 text-center">
      <div>
        <h1 className="mb-2 text-lg font-semibold">The workspace hit an error</h1>
        <p className="mb-4 text-mute">Your saved layouts and drawings are not affected.</p>
        <button type="button" className="btn btn-primary" onClick={reset}>Reload workspace</button>
      </div>
    </main>
  );
}
