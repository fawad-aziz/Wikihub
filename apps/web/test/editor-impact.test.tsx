import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Editor } from "../src/components/Editor";
import type { ActionResult } from "../src/lib/actions";
import type { ImpactCheckResult, ImpactItemView } from "../src/lib/impact";

vi.mock("mermaid", () => ({ default: { initialize: vi.fn(), run: vi.fn() } }));
vi.mock("katex", () => ({ default: { render: vi.fn() } }));

const okSave: ActionResult = { ok: true, path: "Orders API", sha: "new-sha", commit: "c-1" };

const ITEM: ImpactItemView = {
  page: "Billing.md",
  href: "/wiki/Billing",
  signals: ["entity"],
  reason: "Shares the GET /v1/orders/{id} endpoint",
  quote: "GET /v1/orders/{id}",
  confidence: 0.8,
  score: 1,
};

const IMPACT: ImpactCheckResult = {
  ok: true,
  mode: "on",
  trivial: false,
  items: [ITEM],
  errors: [],
  modelCalls: 1,
};

function renderEditor(
  overrides: {
    onCheckImpact?: (args: { ref: string; content: string }) => Promise<ImpactCheckResult>;
    onRate?: (item: ImpactItemView, useful: boolean) => Promise<unknown>;
  } = {},
) {
  const utils = render(
    <Editor
      path="Orders API"
      title="Orders API"
      initialContent="# Orders API"
      sha="base-sha"
      onSave={vi.fn().mockResolvedValue(okSave)}
      onCheckImpact={overrides.onCheckImpact}
      onRate={overrides.onRate}
    />,
  );
  return utils;
}

describe("Editor impact check (M29)", () => {
  it("runs the pipeline on the draft and shows the planted page", async () => {
    const onCheckImpact = vi.fn().mockResolvedValue(IMPACT);
    const onRate = vi.fn().mockResolvedValue({ ok: true });
    renderEditor({ onCheckImpact, onRate });

    expect(screen.queryByRole("link", { name: "Billing" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check impact" }));
    expect(await screen.findByRole("link", { name: "Billing" })).toHaveAttribute(
      "href",
      "/wiki/Billing",
    );
    expect(onCheckImpact).toHaveBeenCalledWith({ ref: "Orders API", content: "# Orders API" });

    fireEvent.click(screen.getByRole("button", { name: "Useful" }));
    await waitFor(() => expect(onRate).toHaveBeenCalledTimes(1));
    expect(onRate).toHaveBeenCalledWith(ITEM, true);
  });

  it("sends the edited draft, not the initial content", async () => {
    const onCheckImpact = vi.fn().mockResolvedValue(IMPACT);
    renderEditor({ onCheckImpact });
    fireEvent.change(screen.getByLabelText("Markdown source"), {
      target: { value: "# Orders API\n\n## Retries\n\nRetry `GET /v1/orders/{id}`." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Check impact" }));
    await screen.findByRole("link", { name: "Billing" });
    expect(onCheckImpact.mock.calls[0]![0]).toMatchObject({
      content: expect.stringContaining("## Retries"),
    });
  });

  it("shows a 401-style error message when the check fails", async () => {
    const onCheckImpact = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      reason: "Sign-in required",
    });
    renderEditor({ onCheckImpact });
    fireEvent.click(screen.getByRole("button", { name: "Check impact" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-in required");
  });

  it("hides the button when no check callback is provided", () => {
    renderEditor();
    expect(screen.queryByRole("button", { name: "Check impact" })).not.toBeInTheDocument();
  });

  it("saves normally when no impact wiring is present", async () => {
    const onSave = vi.fn().mockResolvedValue(okSave);
    render(
      <Editor
        path="FAQ"
        title="FAQ"
        initialContent="# FAQ"
        sha="base-sha"
        onSave={onSave}
        onSaved={() => undefined}
      />,
    );
    fireEvent.change(screen.getByLabelText("Markdown source"), {
      target: { value: "# FAQ\n\nEdited." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      ref: "FAQ",
      content: "# FAQ\n\nEdited.",
      ifSha: "base-sha",
    });
  });
});
