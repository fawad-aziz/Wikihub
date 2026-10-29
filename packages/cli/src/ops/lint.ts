import { lintWiki, type LintReport } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { readWikiMeta } from "./common.js";

export interface LintResult extends LintReport {
  /** True when there are no errors (warnings do not fail lint). */
  ok: boolean;
}

/** Runs `wikihub lint` (PRD M7): naming, .order, links, attachments. */
export async function opLint(store: WikiStore): Promise<LintResult> {
  const meta = await readWikiMeta(store);
  const report = lintWiki({
    pages: meta.pages,
    orders: meta.orders,
    attachments: meta.attachments,
    redirects: meta.redirects,
  });
  return { ...report, ok: report.errors === 0 };
}
