import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImpactPanel } from "../src/components/ImpactPanel";
import type { ImpactCheckView, ImpactItemView } from "../src/components/ImpactPanel";
import type { ImpactItem } from "@wikihub/cli";

const HIGH: ImpactItemView = {
  page: "Billing.md",
  href: "/wiki/Billing",
  signals: ["entity", "search"],
  reason: "Shares the orders lookup endpoint",
  quote: "GET /v1/orders/{id}",
  confidence: 0.8,
  score: 1.2,
};

const LOW: ImpactItemView = {
  page: "QA-Checklist.md",
  href: "/wiki/QA-Checklist",
  signals: ["search"],
  reason: "Mentions the same endpoint in passing",
  quote: "GET /v1/orders",
  confidence: 0.3,
  score: 0.4,
};

function view(items: ImpactItem[], overrides: Partial<ImpactCheckView> = {}): ImpactCheckView {
  return {
    ok: true,
    mode: "on",
    trivial: false,
    items: items.map((item) => ({
      ...item,
      href: `/wiki/${item.page.replace(/\.md$/, "").split("/").pop()}`,
    })),
    errors: [],
    modelCalls: items.length,
    ...overrides,
  };
}

describe("ImpactPanel", () => {
  it("groups items by confidence and shows the evidence", () => {
    render(<ImpactPanel result={view([HIGH, LOW])} onRate={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "High confidence" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Low confidence" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Medium confidence" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/wiki/Billing");
    expect(screen.getByText("GET /v1/orders/{id}")).toBeInTheDocument();
    expect(screen.getByText("entity")).toBeInTheDocument();
  });

  it("records feedback when a rating is clicked and then disables both buttons", async () => {
    const onRate = vi.fn().mockResolvedValue({ ok: true });
    render(<ImpactPanel result={view([HIGH])} onRate={onRate} />);
    fireEvent.click(screen.getByRole("button", { name: "Not useful" }));
    await waitFor(() => expect(onRate).toHaveBeenCalledTimes(1));
    expect(onRate).toHaveBeenCalledWith(HIGH, false);
    expect(screen.getByRole("button", { name: "Useful" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Not useful" })).toBeDisabled();
    expect(screen.getByText("Thanks - marked not useful")).toBeInTheDocument();
  });

  it("shows the shadow notice instead of items", () => {
    render(<ImpactPanel result={view([HIGH], { mode: "shadow" })} onRate={vi.fn()} />);
    expect(screen.getByText("Shadow mode: results recorded, not shown.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Billing" })).not.toBeInTheDocument();
  });

  it("shows the trivial notice when the judge was skipped", () => {
    render(<ImpactPanel result={view([], { trivial: true })} onRate={vi.fn()} />);
    expect(screen.getByText("Trivial change: the judge was skipped.")).toBeInTheDocument();
  });

  it("says no affected pages when the item list is empty", () => {
    render(<ImpactPanel result={view([])} onRate={vi.fn()} />);
    expect(screen.getByText(/No affected pages found/)).toBeInTheDocument();
  });
});
