import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WikiShell, NAV_HIDDEN_STORAGE_KEY } from "../src/components/WikiShell";
import type { TreeNode } from "@wikihub/cli";

const tree: TreeNode[] = [
  { path: "Home", title: "Home", children: [] },
  {
    path: "Setup-Guide",
    title: "Setup Guide",
    children: [{ path: "Setup-Guide/Windows", title: "Windows", children: [] }],
  },
];

function renderShell() {
  return render(
    <WikiShell tree={tree} currentPath={null}>
      <p>content</p>
    </WikiShell>,
  );
}

afterEach(() => {
  window.localStorage.clear();
});

describe("WikiShell navigation collapse", () => {
  it("starts expanded and offers a hide toggle wired to the sidebar", () => {
    renderShell();
    const toggle = screen.getByRole("button", { name: "Hide page navigation" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", "wikihub-sidebar");
    expect(screen.getByRole("navigation", { name: "Wiki pages" })).toBeVisible();
  });

  it("hides the sidebar, flips the toggle, and remembers the choice", () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Hide page navigation" }));
    // A hidden nav computes an empty accessible name, so match by role only.
    expect(screen.getByRole("navigation", { hidden: true })).not.toBeVisible();
    const toggle = screen.getByRole("button", { name: "Show page navigation" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(window.localStorage.getItem(NAV_HIDDEN_STORAGE_KEY)).toBe("1");
  });

  it("restores the sidebar and clears the stored choice", () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Hide page navigation" }));
    fireEvent.click(screen.getByRole("button", { name: "Show page navigation" }));
    expect(screen.getByRole("navigation", { name: "Wiki pages" })).toBeVisible();
    expect(window.localStorage.getItem(NAV_HIDDEN_STORAGE_KEY)).toBe("0");
  });

  it("restores a hidden navigation from storage after mount", () => {
    window.localStorage.setItem(NAV_HIDDEN_STORAGE_KEY, "1");
    renderShell();
    expect(screen.getByRole("navigation", { hidden: true })).not.toBeVisible();
    const toggle = screen.getByRole("button", { name: "Show page navigation" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });
});
