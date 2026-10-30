// M18: report shape and rendering for `wikihub import ado` (PRD section 7,
// step 2). Pure: the caller supplies the snapshot and scanner results.
import type { LintIssue, LintReport } from "@wikihub/core";
import type {
  CaseCollision,
  OverLongPath,
  SecretFinding,
  UnsupportedSyntax,
} from "./importScan.js";

export interface ImportCounts {
  pages: number;
  attachments: number;
  attachmentBytes: number;
  /** Attachment sizes, sorted by path. */
  attachmentSizes: Array<{ path: string; bytes: number }>;
}

export interface ImportFindings {
  brokenLinks: LintIssue[];
  orphanFiles: LintIssue[];
  caseCollisions: CaseCollision[];
  overLongPaths: OverLongPath[];
  unsupportedSyntax: UnsupportedSyntax[];
  secrets: SecretFinding[];
}

export interface ImportReport {
  source: string;
  /** Directory the report files were written to. */
  out: string;
  generatedAt: string;
  dryRun: boolean;
  counts: ImportCounts;
  /** ADO page id -> path, from the (possibly mocked) REST API. */
  pageIdMap: Record<string, string>;
  findings: ImportFindings;
  lint: LintReport;
  totalFindings: number;
  /** Informational notes, e.g. that --apply is not yet writing (M18). */
  notes: string[];
}

export interface ImportReportInput {
  source: string;
  out: string;
  generatedAt: string;
  dryRun: boolean;
  pages: Record<string, string>;
  attachmentSizes: Array<{ path: string; bytes: number }>;
  pageIdMap: Record<string, string>;
  lint: LintReport;
  caseCollisions: CaseCollision[];
  overLongPaths: OverLongPath[];
  unsupportedSyntax: UnsupportedSyntax[];
  secrets: SecretFinding[];
  notes: string[];
}

/** Assembles the import report from a snapshot and scanner results. */
export function buildImportReport(input: ImportReportInput): ImportReport {
  const findings: ImportFindings = {
    brokenLinks: input.lint.issues.filter((i) => i.rule === "broken-link"),
    orphanFiles: input.lint.issues.filter(
      (i) => i.rule === "orphan-page" || i.rule === "orphan-attachment",
    ),
    caseCollisions: input.caseCollisions,
    overLongPaths: input.overLongPaths,
    unsupportedSyntax: input.unsupportedSyntax,
    secrets: input.secrets,
  };
  const sizes = [...input.attachmentSizes].sort((a, b) => (a.path < b.path ? -1 : 1));
  const counts: ImportCounts = {
    pages: Object.keys(input.pages).length,
    attachments: sizes.length,
    attachmentBytes: sizes.reduce((sum, s) => sum + s.bytes, 0),
    attachmentSizes: sizes,
  };
  const totalFindings =
    findings.brokenLinks.length +
    findings.orphanFiles.length +
    findings.caseCollisions.length +
    findings.overLongPaths.length +
    findings.unsupportedSyntax.length +
    findings.secrets.length;
  return {
    source: input.source,
    out: input.out,
    generatedAt: input.generatedAt,
    dryRun: input.dryRun,
    counts,
    pageIdMap: input.pageIdMap,
    findings,
    lint: input.lint,
    totalFindings,
    notes: input.notes,
  };
}

/** Renders the human-readable report.md. */
export function renderImportMd(report: ImportReport): string {
  const lines: string[] = [];
  const push = (s = ""): void => {
    lines.push(s);
  };
  push("# Import report - ADO wiki");
  push();
  push(`- Source: ${report.source}`);
  push(`- Generated: ${report.generatedAt}`);
  push(`- Mode: ${report.dryRun ? "dry run (nothing was written)" : "apply requested"}`);
  if (report.notes.length > 0) {
    push();
    push("Notes:");
    for (const note of report.notes) push(`- ${note}`);
  }
  push();
  push("## Counts");
  push();
  push(`- Pages: ${report.counts.pages}`);
  push(
    `- Attachments: ${report.counts.attachments} (${report.counts.attachmentBytes} bytes total)`,
  );
  for (const s of report.counts.attachmentSizes) push(`  - ${s.path} (${s.bytes} bytes)`);
  push(`- Page IDs mapped via REST: ${Object.keys(report.pageIdMap).length}`);
  push();
  push(`## Findings (${report.totalFindings} total)`);
  push();
  section(
    lines,
    "Broken links",
    report.findings.brokenLinks.map(
      (i) => `- ${i.path}: ${i.message}${i.detail ? ` (${i.detail})` : ""}`,
    ),
  );
  section(
    lines,
    "Orphan files",
    report.findings.orphanFiles.map((i) => `- ${i.path}: ${i.message}`),
  );
  section(
    lines,
    "Case collisions",
    report.findings.caseCollisions.map(
      (c) => `- ${c.paths.join(" / ")} (same name, different case)`,
    ),
  );
  section(
    lines,
    "Over-long paths",
    report.findings.overLongPaths.map((p) => `- ${p.path} (${p.length} chars, limit ${p.limit})`),
  );
  section(
    lines,
    "Unsupported syntax",
    report.findings.unsupportedSyntax.map((u) => `- ${u.path}:${u.line} \`${u.syntax}\``),
  );
  section(
    lines,
    "Secrets",
    report.findings.secrets.map((s) => `- ${s.path}:${s.line} ${s.pattern} (${s.match})`),
  );
  push();
  push("## Lint");
  push();
  if (report.lint.issues.length === 0) push("OK: no issues found.");
  else {
    for (const i of report.lint.issues)
      push(`- ${i.severity} ${i.rule} ${i.path}: ${i.message}${i.detail ? ` (${i.detail})` : ""}`);
    push(`${report.lint.errors} error(s), ${report.lint.warnings} warning(s)`);
  }
  return lines.join("\n") + "\n";
}

function section(lines: string[], heading: string, items: string[]): void {
  lines.push(`### ${heading} (${items.length})`);
  if (items.length === 0) lines.push("- none");
  else lines.push(...items);
  lines.push();
}
