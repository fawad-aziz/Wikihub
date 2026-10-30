// M17: the navigation views - breadcrumbs, TOC pane, backlinks (FR-21, FR-22).
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BacklinksView } from "../src/components/BacklinksView";
import { Breadcrumbs } from "../src/components/Breadcrumbs";
import { TocPane } from "../src/components/TocPane";

describe("Breadcrumbs", () => {
  it("links every crumb except the current page", () => {
    render(
      <Breadcrumbs
        items={[
          { title: "Team Handbook", path: "Team-Handbook" },
          { title: "Meetings", path: "Team-Handbook/Meetings" },
        ]}
      />,
    );
    const link = screen.getByRole("link", { name: "Team Handbook" });
    expect(link).toHaveAttribute("href", "/wiki/Team%20Handbook");
    expect(screen.getByText("Meetings").tagName).not.toBe("A");
  });

  it("renders nothing for an empty chain", () => {
    const { container } = render(<Breadcrumbs items={[]} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("TocPane", () => {
  it("links the headings with their slugs", () => {
    render(
      <TocPane
        headings={[
          { id: "setup", text: "Setup", depth: 2 },
          { id: "options", text: "Options", depth: 3 },
        ]}
      />,
    );
    expect(screen.getByRole("heading", { name: "On this page" })).toBeTruthy();
    const setup = screen.getByRole("link", { name: "Setup" });
    expect(setup).toHaveAttribute("href", "#setup");
    expect(screen.getByRole("link", { name: "Options" })).toHaveAttribute("href", "#options");
  });

  it("renders nothing when there are no headings", () => {
    const { container } = render(<TocPane headings={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("ignores the page title (h1)", () => {
    const { container } = render(<TocPane headings={[{ id: "t", text: "T", depth: 1 }]} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("BacklinksView", () => {
  it("lists the pages that link to the current page", () => {
    render(<BacklinksView links={[{ title: "Onboarding", path: "Team-Handbook/Onboarding" }]} />);
    expect(screen.getByRole("heading", { name: "Links to this page" })).toBeTruthy();
    const link = screen.getByRole("link", { name: "Onboarding" });
    expect(link).toHaveAttribute("href", "/wiki/Team%20Handbook/Onboarding");
  });

  it("shows a message when nothing links here", () => {
    render(<BacklinksView links={[]} />);
    expect(screen.getByText("No links to this page")).toBeTruthy();
  });
});
