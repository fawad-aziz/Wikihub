// M16: the history view renders the commit list and the highlighted diff (FR-12).
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { LogEntry } from "@wikihub/storage";
import { HistoryView } from "../src/components/HistoryView";

function entry(sha: string, message: string): LogEntry {
  return {
    sha,
    author: { name: "Ada", email: "ada@example.com" },
    date: "2026-10-29T12:00:00Z",
    message,
  };
}

const entries = [
  entry("a".repeat(40), "third edit"),
  entry("b".repeat(40), "second edit"),
  entry("c".repeat(40), "first edit"),
];

describe("HistoryView", () => {
  it("lists the commit entries with author, date and message", () => {
    render(<HistoryView title="Home" entries={entries} diff={null} />);
    expect(screen.getByText("third edit")).toBeTruthy();
    expect(screen.getByText("second edit")).toBeTruthy();
    expect(screen.getByText("first edit")).toBeTruthy();
    expect(screen.getAllByText("Ada")).toHaveLength(3);
    expect(screen.getAllByText("2026-10-29T12:00:00Z")).toHaveLength(3);
  });

  it("highlights added and removed lines in the diff", () => {
    const diff = [
      { type: "same" as const, text: "one" },
      { type: "remove" as const, text: "two" },
      { type: "add" as const, text: "changed" },
    ];
    render(<HistoryView title="Home" entries={entries} diff={diff} />);
    const removed = screen.getByText("- two").closest(".diff__line");
    expect(removed?.className).toContain("diff__line--del");
    const added = screen.getByText("+ changed").closest(".diff__line");
    expect(added?.className).toContain("diff__line--add");
    const same = screen.getByText("one").closest(".diff__line");
    expect(same?.className).toContain("diff__line");
  });

  it("offers a compare form with one option per commit", () => {
    render(<HistoryView title="Home" entries={entries} diff={null} />);
    const selects = screen.getAllByRole("combobox");
    expect(selects).toHaveLength(2);
    const options = screen.getAllByRole("option");
    expect(options.map((o) => (o as HTMLOptionElement).value)).toEqual([
      "a".repeat(40),
      "b".repeat(40),
      "c".repeat(40),
      "a".repeat(40),
      "b".repeat(40),
      "c".repeat(40),
    ]);
  });
});
