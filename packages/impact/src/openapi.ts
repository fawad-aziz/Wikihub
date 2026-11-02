/**
 * M32: OpenAPI spec parsing (IA-11). Pure: turns one spec source into
 * deterministic entities (operation, parameter, schema, error code) so a
 * code-repo change can be matched against the wiki entity index. Value
 * formats mirror the wiki entity extractors: operations are
 * "METHOD /path" endpoint values, parameters and schemas are identifier
 * values, and numeric error codes become E-codes.
 */
import * as yaml from "yaml";

export type OpenApiKind = "operation" | "parameter" | "schema" | "error";

/** One entity extracted from an OpenAPI document. */
export interface OpenApiEntity {
  kind: OpenApiKind;
  /** Human name: operationId, parameter name, schema name or code. */
  name: string;
  /** Value used for wiki entity matching (see module docs). */
  value: string;
}

export interface OpenApiParseResult {
  entities: OpenApiEntity[];
  /** Non-empty when the spec failed to parse; the spec is reported, not ignored. */
  errors: string[];
}

export interface OpenApiDiff {
  added: OpenApiEntity[];
  removed: OpenApiEntity[];
}

const METHODS = ["get", "put", "post", "delete", "patch", "options", "head", "trace"];
const ERROR_CODE_RE = /^[45]\d\d$/;
const PARAM_REF_PREFIX = "#/components/parameters/";

interface Doc {
  [key: string]: unknown;
}

function asDoc(value: unknown): Doc | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  return value as Doc;
}

/** Parameter names at one level, resolving #/components/parameters refs. */
function paramNames(raw: unknown, components: Doc): string[] {
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const item of raw) {
    const doc = asDoc(item);
    if (doc === null) continue;
    if (typeof doc["name"] === "string") {
      names.push(doc["name"]);
      continue;
    }
    const ref = typeof doc["$ref"] === "string" ? doc["$ref"] : "";
    if (ref.startsWith(PARAM_REF_PREFIX)) {
      const target = asDoc(asDoc(components["parameters"])?.[ref.slice(PARAM_REF_PREFIX.length)]);
      if (target !== null && typeof target["name"] === "string") names.push(target["name"]);
    }
  }
  return names;
}

/** Entities of one path item: its operations, parameters and error codes. */
function collectPath(path: string, pathItem: Doc, components: Doc, out: OpenApiEntity[]): void {
  const pathLevel = paramNames(pathItem["parameters"], components);
  for (const method of METHODS) {
    const op = asDoc(pathItem[method]);
    if (op === null) continue;
    const value = `${method.toUpperCase()} ${path}`;
    out.push({
      kind: "operation",
      name: typeof op["operationId"] === "string" ? op["operationId"] : value,
      value,
    });
    for (const name of [...new Set([...pathLevel, ...paramNames(op["parameters"], components)])]) {
      out.push({ kind: "parameter", name, value: name });
    }
    const responses = asDoc(op["responses"]);
    if (responses !== null) {
      for (const code of Object.keys(responses)) {
        if (ERROR_CODE_RE.test(code)) out.push({ kind: "error", name: code, value: `E${code}` });
      }
    }
  }
}

function dedupeAndSort(entities: OpenApiEntity[]): OpenApiEntity[] {
  const seen = new Map<string, OpenApiEntity>();
  for (const entity of entities) {
    const key = `${entity.kind}\u0000${entity.value}`;
    if (!seen.has(key)) seen.set(key, entity);
  }
  return [...seen.values()].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) ||
      a.value.localeCompare(b.value) ||
      a.name.localeCompare(b.name),
  );
}

/**
 * Parses one OpenAPI document (JSON or YAML by extension). Unparseable
 * specs return their error instead of throwing, so callers can report
 * them. An empty source is an empty spec (a deleted file).
 */
export function parseOpenApi(source: string, fileName: string): OpenApiParseResult {
  if (source.trim() === "") return { entities: [], errors: [] };
  let doc: unknown;
  try {
    doc = /\.json$/i.test(fileName) ? JSON.parse(source) : yaml.parse(source);
  } catch (err) {
    return {
      entities: [],
      errors: [`${fileName}: ${err instanceof Error ? err.message : String(err)}`],
    };
  }
  const root = asDoc(doc);
  if (root === null) return { entities: [], errors: [`${fileName}: no paths object`] };
  const paths = asDoc(root["paths"]);
  if (paths === null) return { entities: [], errors: [`${fileName}: no paths object`] };
  const components = asDoc(root["components"]) ?? {};
  const entities: OpenApiEntity[] = [];
  for (const schemaName of Object.keys(asDoc(components["schemas"]) ?? {})) {
    entities.push({ kind: "schema", name: schemaName, value: schemaName });
  }
  for (const [path, pathItemRaw] of Object.entries(paths)) {
    const pathItem = asDoc(pathItemRaw);
    if (pathItem === null) continue;
    collectPath(path, pathItem, components, entities);
  }
  return { entities: dedupeAndSort(entities), errors: [] };
}

/** Entities added/removed between two parsed specs, keyed by kind + value. */
export function diffOpenApi(before: OpenApiEntity[], after: OpenApiEntity[]): OpenApiDiff {
  const key = (entity: OpenApiEntity): string => `${entity.kind}\u0000${entity.value}`;
  const beforeKeys = new Set(before.map(key));
  const afterKeys = new Set(after.map(key));
  return {
    added: after.filter((entity) => !beforeKeys.has(key(entity))),
    removed: before.filter((entity) => !afterKeys.has(key(entity))),
  };
}
