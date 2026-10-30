// @wikihub/storage - WikiStore interface and implementations.
// M4: types, blob, LocalFsStore, contract. M10: GitHubStore. M15: search.
export * from "./types.js";
export * from "./blob.js";
export * from "./local.js";
// contract.js (the vitest-based contract suite) is not re-exported: the
// package entry must stay loadable by the CLI and the web app without the
// test runner (M20). Tests import it via a relative path.
export * from "./gitclient.js";
export * from "./github.js";
