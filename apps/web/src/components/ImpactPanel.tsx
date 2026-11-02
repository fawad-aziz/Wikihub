"use client";

import { useState } from "react";
import { fileNameToTitle } from "@wikihub/core";
import type { ImpactCheckResult, ImpactItemView } from "../lib/impact";
export type { ImpactItemView };

export type ImpactCheckView = Exclude<ImpactCheckResult, { ok: false }>;

export interface ImpactPanelProps {
  result: ImpactCheckView;
  onRate: (item: ImpactItemView, useful: boolean) => Promise<unknown>;
}

/** Confidence thresholds for the panel's three groups (M29). */
const HIGH = 0.75;
const MEDIUM = 0.4;

interface Group {
  label: string;
  items: ImpactItemView[];
}

/** Splits items into high / medium / low confidence groups, order kept. */
function groupItems(items: ImpactItemView[]): Group[] {
  const groups: Group[] = [
    { label: "High confidence", items: [] },
    { label: "Medium confidence", items: [] },
    { label: "Low confidence", items: [] },
  ];
  for (const item of items) {
    const group =
      item.confidence >= HIGH ? groups[0]! : item.confidence >= MEDIUM ? groups[1]! : groups[2]!;
    group.items.push(item);
  }
  return groups.filter((group) => group.items.length > 0);
}

/** Display title: last path segment decoded back to its page title. */
function titleOf(page: string): string {
  const base = page.replace(/\.md$/, "").split("/").pop() ?? page;
  try {
    return fileNameToTitle(base);
  } catch {
    return base;
  }
}

/** One candidate: link, reason, verbatim quote, signals, feedback buttons. */
function ImpactRow({ item, onRate }: { item: ImpactItemView; onRate: ImpactPanelProps["onRate"] }) {
  const [rated, setRated] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  async function rate(useful: boolean) {
    if (busy || rated !== null) return;
    setBusy(true);
    await onRate(item, useful);
    setBusy(false);
    setRated(useful);
  }

  return (
    <li className="wikihub-impact-item">
      <a href={item.href} className="wikihub-impact-link">
        {titleOf(item.page)}
      </a>
      <span className="wikihub-impact-confidence">{Math.round(item.confidence * 100)}%</span>
      <p className="wikihub-impact-reason">{item.reason}</p>
      {item.quote !== "" && <blockquote className="wikihub-impact-quote">{item.quote}</blockquote>}
      {item.signals.length > 0 && (
        <ul className="wikihub-impact-signals">
          {item.signals.map((signal) => (
            <li key={signal}>{signal}</li>
          ))}
        </ul>
      )}
      <div className="wikihub-impact-feedback">
        <button type="button" disabled={busy || rated !== null} onClick={() => rate(true)}>
          Useful
        </button>
        <button type="button" disabled={busy || rated !== null} onClick={() => rate(false)}>
          Not useful
        </button>
        {rated !== null && (
          <span className="wikihub-impact-rated">
            {rated ? "Thanks - marked useful" : "Thanks - marked not useful"}
          </span>
        )}
      </div>
    </li>
  );
}

/** The impact side panel next to the editor: grouped affected pages (M29). */
export function ImpactPanel({ result, onRate }: ImpactPanelProps) {
  const { mode, trivial, items, errors, modelCalls } = result;
  if (mode === "shadow") {
    return (
      <section className="wikihub-impact" aria-label="Impact analysis">
        <p>Shadow mode: results recorded, not shown.</p>
      </section>
    );
  }
  if (trivial) {
    return (
      <section className="wikihub-impact" aria-label="Impact analysis">
        <p>Trivial change: the judge was skipped.</p>
      </section>
    );
  }
  if (items.length === 0) {
    return (
      <section className="wikihub-impact" aria-label="Impact analysis">
        <p>
          No affected pages found ({modelCalls} model call{modelCalls === 1 ? "" : "s"}).
        </p>
      </section>
    );
  }
  const groups = groupItems(items);
  return (
    <section className="wikihub-impact" aria-label="Impact analysis">
      <h2>Potentially affected pages</h2>
      {groups.map((group) => (
        <div key={group.label} className="wikihub-impact-group">
          <h3>{group.label}</h3>
          <ul>
            {group.items.map((item) => (
              <ImpactRow key={item.page} item={item} onRate={onRate} />
            ))}
          </ul>
        </div>
      ))}
      {errors.length > 0 && (
        <p className="wikihub-error">
          {errors.length} candidate{errors.length === 1 ? "" : "s"} could not be judged
        </p>
      )}
    </section>
  );
}
