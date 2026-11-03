"use client";

import { Fragment, useState } from "react";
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

function badgeClass(confidence: number): string {
  return confidence >= HIGH
    ? "badge badge--high"
    : confidence >= MEDIUM
      ? "badge badge--medium"
      : "badge";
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
    <article className="impact__item">
      <h3>
        <a href={item.href}>{titleOf(item.page)}</a>{" "}
        <span className={badgeClass(item.confidence)}>{Math.round(item.confidence * 100)}%</span>
      </h3>
      <p className="impact__why">{item.reason}</p>
      {item.quote !== "" && <blockquote className="impact__quote">{item.quote}</blockquote>}
      <div className="impact__foot">
        <button
          type="button"
          className="btn btn--quiet"
          disabled={busy || rated !== null}
          onClick={() => rate(true)}
        >
          Useful
        </button>
        <button
          type="button"
          className="btn btn--quiet"
          disabled={busy || rated !== null}
          onClick={() => rate(false)}
        >
          Not useful
        </button>
        {item.signals.length > 0 && (
          <span className="stamp">
            Found by:{" "}
            {item.signals.map((signal, index) => (
              <Fragment key={signal}>
                <span>{signal}</span>
                {index < item.signals.length - 1 ? ", " : ""}
              </Fragment>
            ))}
          </span>
        )}
        {rated !== null && (
          <span className="stamp">
            {rated ? "Thanks - marked useful" : "Thanks - marked not useful"}
          </span>
        )}
      </div>
    </article>
  );
}

/** The impact side panel next to the editor: grouped affected pages (M29). */
export function ImpactPanel({ result, onRate }: ImpactPanelProps) {
  const { mode, trivial, items, errors, modelCalls } = result;
  if (mode === "shadow") {
    return (
      <aside className="impact" aria-label="Impact analysis">
        <p>Shadow mode: results recorded, not shown.</p>
      </aside>
    );
  }
  if (trivial) {
    return (
      <aside className="impact" aria-label="Impact analysis">
        <p>Trivial change: the judge was skipped.</p>
      </aside>
    );
  }
  if (items.length === 0) {
    return (
      <aside className="impact" aria-label="Impact analysis">
        <p>
          No affected pages found ({modelCalls} model call{modelCalls === 1 ? "" : "s"}).
        </p>
      </aside>
    );
  }
  const groups = groupItems(items);
  return (
    <aside className="impact" aria-label="Impact analysis">
      <div className="impact__head">
        <h2>Potentially affected pages</h2>
        <span className="badge">
          {items.length} page{items.length === 1 ? "" : "s"}
        </span>
      </div>
      {groups.map((group) => (
        <div key={group.label}>
          <h3 className="impact__group">{group.label}</h3>
          {group.items.map((item) => (
            <ImpactRow key={item.page} item={item} onRate={onRate} />
          ))}
        </div>
      ))}
      {errors.length > 0 && (
        <p className="field__error">
          {errors.length} candidate{errors.length === 1 ? "" : "s"} could not be judged
        </p>
      )}
    </aside>
  );
}
