/**
 * Minimal type surface of node:sqlite (Node >= 22.5), enough for the impact
 * index. The repo pins @types/node@20, which does not ship these types; this
 * shim keeps the package typechecking without a dependency bump (M26).
 */
declare module "node:sqlite" {
  export interface StatementResultInfo {
    changes: number;
    lastInsertRowid: number | bigint;
  }
  export class StatementSync {
    all(...anonymousParameters: unknown[]): unknown[];
    get(...anonymousParameters: unknown[]): unknown;
    run(...anonymousParameters: unknown[]): StatementResultInfo;
  }
  export class DatabaseSync {
    constructor(filename: string, options?: { open?: boolean });
    exec(sql: string): this;
    prepare(sql: string): StatementSync;
    close(): this;
  }
}
