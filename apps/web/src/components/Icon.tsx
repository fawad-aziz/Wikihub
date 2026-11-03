/**
 * Inline SVG icon system for the Wikihub UI kit. Every symbol is defined once
 * in a hidden sprite (IconSprite) and referenced by Icon via <use>. The kit
 * ships no icon package, so the paths come from design/reference.html plus a
 * few editor-toolbar glyphs.
 */
export const ICON_NAMES = [
  "search",
  "sidebar",
  "chevron",
  "down",
  "edit",
  "more",
  "plus",
  "move",
  "trash",
  "moon",
  "bold",
  "italic",
  "link",
  "code",
  "list",
  "ol",
  "table",
  "image",
  "heading",
  "quote",
  "math",
  "spark",
  "warn",
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** Inner SVG markup per symbol (16x16 viewBox). */
const PATHS: Record<IconName, string> = {
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>',
  sidebar: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M6 3v10"/>',
  chevron: '<path d="m6 3.5 4.5 4.5L6 12.5"/>',
  down: '<path d="m4 6 4 4 4-4"/>',
  edit: '<path d="M10.5 3.5 12.5 5.5 5.5 12.5 3 13l.5-2.5z"/>',
  more: '<circle cx="3.5" cy="8" r=".6"/><circle cx="8" cy="8" r=".6"/><circle cx="12.5" cy="8" r=".6"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  move: '<path d="M3 8h10m-3-3 3 3-3 3"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8h6l.5-8"/>',
  moon: '<path d="M13 9.5A5.5 5.5 0 0 1 6.5 3 5.5 5.5 0 1 0 13 9.5z"/>',
  bold: '<path d="M5 3h3.5a2.2 2.2 0 0 1 0 4.5H5zm0 4.5h4a2.2 2.2 0 0 1 0 4.5H5z"/>',
  italic: '<path d="M7 3h4M5 13h4M9.5 3 6.5 13"/>',
  link: '<path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.7.7M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.7-.7"/>',
  code: '<path d="m5.5 5-3 3 3 3m5-6 3 3-3 3"/>',
  list: '<path d="M6 4h7M6 8h7M6 12h7M3 4h.01M3 8h.01M3 12h.01"/>',
  ol: '<path d="M7 4.5h6M7 8h6M7 11.5h6M3.6 3.5l-1 3h1.8"/>',
  table:
    '<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M2.5 6.5h11M2.5 9.8h11M7 3v10"/>',
  image:
    '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1"/><path d="m3 12 3.5-3 2.5 2 2-1.5 2.5 2"/>',
  heading: '<path d="M4.5 3.5v9M11.5 3.5v9M4.5 8h7"/>',
  quote: '<path d="M4 4.5h2.5v3H5c0 1.6-.7 2.7-2 3.5M10 4.5h2.5v3H11.5c0 1.6-.7 2.7-2 3.5"/>',
  math: '<path d="M4 4.5h9M6.5 4.5V13M11 4.5V13"/>',
  spark: '<path d="M8 2.5 9.4 6.6 13.5 8 9.4 9.4 8 13.5 6.6 9.4 2.5 8 6.6 6.6z"/>',
  warn: '<path d="M8 2.5 14 13H2zM8 6.5v3M8 11.2h.01"/>',
};

/** One hidden sprite holding every symbol; render it once in the root layout. */
export function IconSprite(): React.ReactElement {
  const symbols = ICON_NAMES.map(
    (name) => `<symbol id="i-${name}" viewBox="0 0 16 16">${PATHS[name]}</symbol>`,
  ).join("");
  return (
    <svg
      width="0"
      height="0"
      style={{ position: "absolute" }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: symbols }}
    />
  );
}

/** A single icon: <use href="#i-name"/> referencing the sprite. */
export function Icon({ name }: { name: IconName }): React.ReactElement {
  return (
    <svg className="icon" aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}
