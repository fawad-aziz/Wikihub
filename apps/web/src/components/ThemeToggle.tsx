"use client";

import { Icon } from "./Icon";

type Theme = "light" | "dark" | "os";

/** Persists the choice in a cookie so the server renders the right theme. */
function setCookie(value: Theme): void {
  document.cookie = `wikihub-theme=${value === "os" ? "" : value}; path=/; max-age=${
    value === "os" ? 0 : 31_536_000
  }; SameSite=Lax`;
}

/** Cycles light -> dark -> follow the OS (design rule 4). Reads the live
 *  <html data-theme> attribute so the cycle is always correct. */
export function ThemeToggle() {
  const cycle = (): void => {
    const attr = document.documentElement.getAttribute("data-theme");
    const current: Theme = attr === "light" || attr === "dark" ? attr : "os";
    const next: Theme = current === "light" ? "dark" : current === "dark" ? "os" : "light";
    if (next === "os") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", next);
    setCookie(next);
  };
  return (
    <button
      type="button"
      className="btn btn--quiet btn--icon"
      onClick={cycle}
      aria-label="Switch theme"
    >
      <Icon name="moon" />
    </button>
  );
}
