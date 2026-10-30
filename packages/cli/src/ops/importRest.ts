// M18: ADO REST client for `wikihub import ado` (PRD section 7, step 1).
// The page-id map comes from the Wikis and Pages REST APIs. Tests use a
// mocked fetch; the assumed endpoint behaviour is recorded in
// docs/progress.md (never verified against a live ADO in this repo).

export interface AdoRestClient {
  /** Fetches the ADO page id -> wiki path map (paths without `.md`). */
  fetchPageIdMap(): Promise<Record<string, string>>;
  /** Optional: lower-cased user GUID -> display name (the wiki REST API has no such endpoint). */
  fetchUserMap?(): Promise<Record<string, string>>;
}

/** No REST backend (local sources in production). */
export class NoopAdoRestClient implements AdoRestClient {
  async fetchPageIdMap(): Promise<Record<string, string>> {
    return {};
  }
}

export interface AdoWikiTarget {
  /** `https://dev.azure.com/{org}/{project}` */
  baseUrl: string;
  /** The wiki (repo) name, e.g. `project.wiki`. */
  wikiName: string;
}

const ADO_WIKI_URL = /^https:\/\/dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/?#]+)/;

/** Parses an ADO wiki clone URL into a REST target, or null when not ADO. */
export function parseAdoWikiUrl(url: string): AdoWikiTarget | null {
  const m = url.match(ADO_WIKI_URL);
  if (m === null) return null;
  return { baseUrl: `https://dev.azure.com/${m[1]}/${m[2]}`, wikiName: m[3]! };
}

interface Paged<T> {
  count?: number;
  value: T[];
}

/**
 * HTTP implementation of AdoRestClient. Assumed (documented) ADO behaviour:
 * - `GET {base}/_apis/wiki/wikis?api-version=7.1` lists wikis (id, name);
 * - `GET {base}/_apis/wiki/wikis/{id}/pages?api-version=7.1` lists pages
 *   (numeric id, path);
 * - authentication is `Authorization: Basic base64(":token")`.
 */
export class HttpAdoRestClient implements AdoRestClient {
  constructor(
    private readonly target: AdoWikiTarget,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async getJson<T>(url: string): Promise<T> {
    const res = await this.fetchImpl(url, {
      headers: { Authorization: "Basic " + Buffer.from(`:${this.token}`).toString("base64") },
    });
    if (!res.ok) throw new Error(`ADO REST ${res.status} for ${url}`);
    return (await res.json()) as T;
  }

  async fetchPageIdMap(): Promise<Record<string, string>> {
    const wikis = await this.getJson<Paged<{ id: number; name: string }>>(
      `${this.target.baseUrl}/_apis/wiki/wikis?api-version=7.1`,
    );
    const wiki = wikis.value.find((w) => w.name === this.target.wikiName);
    if (wiki === undefined) throw new Error(`Wiki "${this.target.wikiName}" not found`);
    const pages = await this.getJson<Paged<{ id: number; path: string }>>(
      `${this.target.baseUrl}/_apis/wiki/wikis/${wiki.id}/pages?api-version=7.1`,
    );
    const map: Record<string, string> = {};
    for (const page of pages.value) map[String(page.id)] = page.path;
    return map;
  }
}
