"use client";

interface ErrorPageProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function ErrorPage({ error, reset }: ErrorPageProps) {
  return (
    <main id="main-content" className="wikihub-main">
      <h1>Something went wrong</h1>
      <pre className="wikihub-error-detail">{error.message}</pre>
      {error.digest !== undefined && <p>Digest: {error.digest}</p>}
      <button type="button" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
