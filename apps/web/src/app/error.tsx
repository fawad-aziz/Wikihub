"use client";

import { useEffect } from "react";

/** App-level error boundary rendered in the kit's empty-state layout. */
export default function GlobalError({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => {
    // Surface unexpected client errors for self-hosted operators.
    console.error(error);
  }, [error]);
  return (
    <main className="main">
      <div className="page page--single">
        <div className="empty">
          <h1>Something went wrong</h1>
          <p>{error.message}</p>
          <button type="button" className="btn btn--primary" onClick={reset}>
            Try again
          </button>
        </div>
      </div>
    </main>
  );
}
