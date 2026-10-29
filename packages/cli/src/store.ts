import { UsageError } from "./args.js";
import { GitHubStore, LocalFsStore, type WikiStore } from "@wikihub/storage";

/**
 * Creates the WikiStore for a CLI invocation (FR-26: multiple wikis, each its
 * own repo, with a switcher). GitHub mode when WIKIHUB_GITHUB_REPOS is set
 * (JSON map of wiki name to "owner/repo"); otherwise local mode via
 * WIKIHUB_LOCAL_REPOS (JSON map of wiki name to directory) or a single
 * WIKIHUB_REPO directory.
 */
export function makeStore(wiki: string | undefined, env: NodeJS.ProcessEnv): WikiStore {
  const githubRepos = parseJsonMap(env.WIKIHUB_GITHUB_REPOS, "WIKIHUB_GITHUB_REPOS");
  if (githubRepos.size > 0) {
    const key = pickWiki(githubRepos, wiki, "WIKIHUB_GITHUB_REPOS");
    const spec = githubRepos.get(key)!;
    const slash = spec.indexOf("/");
    const owner = slash === -1 ? "" : spec.slice(0, slash);
    const repo = slash === -1 ? spec : spec.slice(slash + 1);
    if (!owner || !repo)
      throw new UsageError(`WIKIHUB_GITHUB_REPOS value "${spec}" must be "owner/repo"`);
    return new GitHubStore({ owner, repo, env });
  }
  const localRepos = parseJsonMap(env.WIKIHUB_LOCAL_REPOS, "WIKIHUB_LOCAL_REPOS");
  if (localRepos.size > 0) {
    const key = pickWiki(localRepos, wiki, "WIKIHUB_LOCAL_REPOS");
    return new LocalFsStore(localRepos.get(key)!);
  }
  if (env.WIKIHUB_REPO) return new LocalFsStore(env.WIKIHUB_REPO);
  throw new UsageError(
    "No wiki configured. Set WIKIHUB_REPO or WIKIHUB_LOCAL_REPOS (local) or WIKIHUB_GITHUB_REPOS (GitHub).",
  );
}

function parseJsonMap(raw: string | undefined, name: string): Map<string, string> {
  if (raw === undefined || raw === "") return new Map();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new UsageError(`${name} is not valid JSON`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new UsageError(`${name} must be a JSON object of wiki name to value`);
  }
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof v !== "string") throw new UsageError(`${name} values must be strings`);
    out.set(k, v);
  }
  return out;
}

function pickWiki(map: Map<string, string>, wiki: string | undefined, _name: string): string {
  if (wiki !== undefined) {
    if (!map.has(wiki)) {
      throw new UsageError(`Unknown wiki "${wiki}". Available: ${[...map.keys()].join(", ")}`);
    }
    return wiki;
  }
  if (map.size === 1) return [...map.keys()][0]!;
  throw new UsageError(
    `Multiple wikis are configured (${[...map.keys()].join(", ")}); pass --wiki NAME`,
  );
}
