"use client";

import { useState } from "react";
import { pageHref } from "../lib/page";

export interface SearchBoxResult {
  path: string;
  title: string;
  titleMatch: boolean;
  /** Server-produced HTML snippet with <mark> highlights. */
  snippet: string;
}

/** Search box with highlighted snippets (FR-11, M15). */
export function SearchBox() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchBoxResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (trimmed === "" || searching) return;
    setSearching(true);
    setError(null);
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        cache: "no-store",
      });
      const body = (await response.json()) as { results: SearchBoxResult[] };
      setResults(body.results);
    } catch {
      setError("Search failed");
      setResults(null);
    } finally {
      setSearching(false);
    }
  }

  return (
    <form className="wikihub-search" role="search" onSubmit={submit}>
      <input
        aria-label="Search the wiki"
        className="wikihub-search-input"
        placeholder="Search the wiki"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        disabled={searching}
      />
      <button type="submit" className="wikihub-button" disabled={searching}>
        Search
      </button>
      {searching && <p className="wikihub-upload-status">Searching…</p>}
      {error !== null && (
        <p role="alert" className="wikihub-error">
          {error}
        </p>
      )}
      {results !== null && results.length === 0 && (
        <p className="wikihub-search-empty">No results</p>
      )}
      {results !== null && results.length > 0 && (
        <ul className="wikihub-search-results">
          {results.map((r) => (
            <li key={r.path}>
              <a href={pageHref(r.path)}>{r.title}</a>
              <span
                className="wikihub-search-snippet"
                dangerouslySetInnerHTML={{ __html: r.snippet }}
              />
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
