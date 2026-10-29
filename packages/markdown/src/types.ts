export interface TospPage {
  title: string;
  /** Wiki-relative path without `.md`. */
  path: string;
}

export interface RenderOptions {
  /** Resolver returning the sub-pages for the `[[_TOSP_]]` token. */
  tosp?: (basePath: string) => TospPage[];
  /** Extra hast plugins run after the built-in pipeline (e.g. web link rewriting). */
  plugins?: Array<(tree: unknown) => void>;
}

export interface Heading {
  id: string;
  text: string;
  depth: number;
}

export interface RenderResult {
  html: string;
  headings: Heading[];
  frontmatter: Record<string, unknown> | null;
}
