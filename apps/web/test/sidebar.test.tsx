import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Sidebar } from "../src/components/Sidebar";
import type { TreeNode } from "@wikihub/cli";

const tree: TreeNode[] = [
  { path: "Home", title: "Home", children: [] },
  {
    path: "Setup-Guide",
    title: "Setup Guide",
    children: [
      { path: "Setup-Guide/Windows", title: "Windows", children: [] },
      { path: "Setup-Guide/Linux", title: "Linux", children: [] },
    ],
  },
  {
    path: "Team-Handbook",
    title: "Team Handbook",
    children: [{ path: "Team-Handbook/Onboarding", title: "Onboarding", children: [] }],
  },
];

describe("Sidebar", () => {
  it("links use title-encoded URLs", () => {
    render(<Sidebar tree={tree} currentPath={null} />);
    expect(screen.getByRole("link", { name: "Setup Guide" })).toHaveAttribute(
      "href",
      "/wiki/Setup%20Guide",
    );
    expect(screen.getByRole("link", { name: "Windows" })).toHaveAttribute(
      "href",
      "/wiki/Setup%20Guide/Windows",
    );
  });

  it("highlights the current page", () => {
    render(<Sidebar tree={tree} currentPath="Setup-Guide/Windows" />);
    expect(screen.getByRole("link", { name: "Windows" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it("collapses branches that do not contain the current page", () => {
    render(<Sidebar tree={tree} currentPath="Setup-Guide/Windows" />);
    expect(screen.getByRole("link", { name: "Windows" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Onboarding" })).not.toBeInTheDocument();
  });

  it("toggles a branch open and closed", () => {
    render(<Sidebar tree={tree} currentPath={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Collapse Team Handbook" }));
    expect(screen.queryByRole("link", { name: "Onboarding" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Expand Team Handbook" }));
    expect(screen.getByRole("link", { name: "Onboarding" })).toBeInTheDocument();
  });
});
