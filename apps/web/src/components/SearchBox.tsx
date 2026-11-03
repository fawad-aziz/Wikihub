"use client";

import { useState } from "react";
import { pageHref } from "../lib/page";
import { Icon } from "./Icon";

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
    <form className="search" role="search" onSubmit={submit}>
      <label className="sr-only" htmlFor="wikihub-search">
        Search the wiki
      </label>
      <Icon name="search" />
      <input
        id="wikihub-search"
        className="search__input"
        type="search"
        placeholder="Search pages"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        disabled={searching}
      />
      <span className="search__kbd kbd">/</span>
      {searching && <p className="stamp">Searching…</p>}
      {error !== null && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
      {results !== null && results.length === 0 && <p className="stamp">No results</p>}
      {results !== null && results.length > 0 && (
        <div className="search-results">
          <ul className="results">
            {results.map((r) => (
              <li key={r.path} className="result">
                <a className="result__title" href={pageHref(r.path)}>
                  {r.title}
                </a>
                <p className="result__snippet" dangerouslySetInnerHTML={{ __html: r.snippet }} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
