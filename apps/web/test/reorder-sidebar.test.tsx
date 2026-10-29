import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Sidebar } from "../src/components/Sidebar";

const tree = [
  { name: "Home", title: "Home", path: "Home", children: [] },
  {
    name: "Setup-Guide",
    title: "Setup Guide",
    path: "Setup-Guide",
    children: [
      { name: "Windows", title: "Windows", path: "Setup-Guide/Windows", children: [] },
      { name: "Linux", title: "Linux", path: "Setup-Guide/Linux", children: [] },
    ],
  },
  { name: "FAQ", title: "FAQ", path: "FAQ", children: [] },
];

describe("Sidebar reorder", () => {
  it("reorders root siblings when a row is dropped on another", () => {
    const onReorder = vi.fn();
    render(<Sidebar tree={tree} currentPath={null} onReorder={onReorder} />);
    fireEvent.dragStart(screen.getByText("Home"));
    fireEvent.drop(screen.getByText("FAQ"));
    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith({ dir: "", order: ["Setup-Guide", "Home", "FAQ"] });
  });

  it("reorders nested siblings and reports their directory", () => {
    const onReorder = vi.fn();
    render(<Sidebar tree={tree} currentPath={null} onReorder={onReorder} />);
    fireEvent.dragStart(screen.getByText("Linux"));
    fireEvent.drop(screen.getByText("Windows"));
    expect(onReorder).toHaveBeenCalledWith({ dir: "Setup-Guide", order: ["Linux", "Windows"] });
  });

  it("ignores a drop onto a row in a different directory", () => {
    const onReorder = vi.fn();
    render(<Sidebar tree={tree} currentPath={null} onReorder={onReorder} />);
    fireEvent.dragStart(screen.getByText("Setup Guide"));
    fireEvent.drop(screen.getByText("Windows"));
    expect(onReorder).not.toHaveBeenCalled();
  });

  it("marks rows draggable only when onReorder is provided", () => {
    const withReorder = render(<Sidebar tree={tree} currentPath={null} onReorder={vi.fn()} />);
    const rowA = withReorder.container.querySelector(".wikihub-tree-row");
    expect(rowA).toHaveAttribute("draggable", "true");
    withReorder.unmount();
    const plain = render(<Sidebar tree={tree} currentPath={null} />);
    const rowB = plain.container.querySelector(".wikihub-tree-row");
    expect(rowB).toHaveAttribute("draggable", "false");
  });
});
