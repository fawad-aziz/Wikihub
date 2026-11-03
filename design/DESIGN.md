# Wikihub UI kit: guide for the coding agent

Plain CSS and one reference page. No CSS framework and no build step for styles.

| File             | Purpose                                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tokens.css`     | All colours, type, spacing, radius, shadow, motion. Light and dark.                                                                                         |
| `wikihub.css`    | Every component, in numbered sections. Only uses tokens.                                                                                                    |
| `reference.html` | Open in a browser. Shows Reader, Editor with impact panel, and History, with dark mode, a dialog, the overflow menu and a toast. **Copy markup from here.** |

## Rules

1. Import `tokens.css` then `wikihub.css` once in the root layout (`apps/web/src/app/layout.tsx`). Do not duplicate the CSS into components.
2. Never write a raw colour, pixel size or font in a component. Use a `var(--...)` token. If a token is missing, add it to `tokens.css` for both themes.
3. Reuse the class names as they are. Add a new component by following `.block`, `.block__part`, `.block--modifier`.
4. Theme: set `data-theme="light"` or `"dark"` on `<html>`, stored in a cookie so the server renders the right one. Without the attribute, the OS preference applies.
5. Keep the semantics in the reference: `<nav aria-label="Pages">`, `aria-current="page"` on the current page link and tab, `aria-expanded` on tree toggles and the menu button, `<dialog>` for dialogs, `aria-live` on the toast region.
6. Rendered Markdown HTML from `packages/markdown` goes inside `<div class="prose">`. Wrap each `<table>` in `<div class="table-wrap">`. `[[_TOC_]]` and `[[_TOSP_]]` output goes in `<nav class="toc-inline">`. Mermaid goes in `<div class="mermaid-block">`.
7. The reference page's `<script>` and `.ref-switch` are demo only. Re-implement the behaviour as components.
8. Do not add icon packages. Icons are the inline SVG symbols in `reference.html`; move them to one `Icon` component.

## Design decisions

- **Reading first.** Body text is 16px with a 1.7 line height in a 46rem column (under 80 characters per line). The sidebar and right rail are quiet so the page is what you notice.
- **One accent.** Petrol blue (`--c-accent`) is used for links, the current page and the primary button only. Status colours (success, warning, danger) are for status only.
- **Primary action is Edit.** Move, new subpage and Delete live in the overflow menu, so Delete is never one click away from Edit. Delete and Move still go through dialogs that state what will change (sub-pages, number of links rewritten).
- **Page tree.** The current page has a 3px accent bar and tinted row. Sub-pages are indented under a thin guide line. Drag reordering shows a 2px accent line (`.tree__row--drop-before`).
- **Agent commits are visible.** History shows an `Agent` badge on commits that carry the `Agent: wikihub-skill` trailer.
- **Impact panel** shows evidence first (reason, quote, which signals found it) and a confidence badge, with Useful and Not useful buttons. It is hidden below 1180px width and only appears when "Check impact" is used.

## Where each part is used

| Milestone                 | Uses                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------- |
| M9 web shell              | sections 1, 2, 4, 5, 6, 7, 8, 15 (shell, header, tree, page header, rail, prose, footer, empty state) |
| M11 sign-in               | `.avatar`, `.menu` for the account menu                                                               |
| M12 create and edit       | section 10 (editor, toolbar, front matter), 12 (banner for conflicts), 3 (inputs)                     |
| M13 move, delete, reorder | section 13 (dialog), `.menu`, `.tree__row--dragging` and `--drop-before`                              |
| M14 attachments           | `.toast`, `.field__error` for rejected files                                                          |
| M15 search                | `.search` in the header, section 9 (results page)                                                     |
| M16 history and diff      | section 14                                                                                            |
| M17 navigation polish     | `.crumbs`, `.toc`, `.page-foot` link list                                                             |
| M24 templates             | `.front-matter` form                                                                                  |
| M29 impact report         | section 11 (`.impact`)                                                                                |

## Breakpoints

- Above 1180px: sidebar, content, right rail.
- 820 to 1180px: rail hidden, impact panel hidden in the editor.
- Below 820px: sidebar becomes an overlay (toggle adds `app--sidebar-open`), editor shows the text pane only with a Preview toggle to add, header search shrinks.

## Checks before finishing a UI milestone

- Keyboard: every control reachable, focus ring visible (`:focus-visible` is styled globally).
- Switch the theme and check the screen in both.
- Resize to 390px wide: no horizontal page scroll (tables and code scroll inside their own box).
- Contrast: do not lighten `--c-text-muted` or `--c-text-faint` for body text. Use `--c-text-faint` only for non-essential hints.
