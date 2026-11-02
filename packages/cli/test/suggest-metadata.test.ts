// @vitest-environment node
// M31: front matter backfill (IA-10). suggestFrontMatter derives title,
// apis and depends_on deterministically from a freeform page; the op
// writes the proposals as ONE pull request (never directly to the
// default branch) and only front matter changes.
import { describe, expect, it } from "vitest";
import { extractFrontMatter, serializeFrontMatter } from "@wikihub/core";
import { LocalFsStore } from "@wikihub/storage";
import { makeFakeStore } from "../../storage/test/github-fake.js";
import { opSuggestMetadata, suggestFrontMatter } from "../src/ops/suggestMetadata.js";
import { EXIT } from "../src/output.js";
import { rmTree, seedWiki } from "./helpers.js";

const AUTHOR = { name: "Wikihub", email: "wikihub@localhost" };

describe("suggestFrontMatter (M31)", () => {
  it("derives title, apis and depends_on deterministically, body untouched", () => {
    const body =
      "The orders lookup uses `GET /v1/orders/{id}` and `POST /v1/orders`.\n\n" +
      "See the [CI - Pipeline](CI-%2D-Pipeline.md) page and the [FAQ](/wiki/FAQ).\n";
    const source = `# Orders API\n\n${body}`;
    const known = new Set(["Orders", "CI-%2D-Pipeline", "FAQ"]);
    const proposal = suggestFrontMatter("Orders", source, known);
    expect(proposal).not.toBeNull();
    const p = proposal!;
    expect(p.proposed["title"]).toBe("Orders API");
    expect(p.proposed["apis"]).toEqual(["GET /v1/orders/{id}", "POST /v1/orders"]);
    expect(p.proposed["depends_on"]).toEqual(["CI-%2D-Pipeline", "FAQ"]);
    expect(p.fields).toEqual(["title", "apis", "depends_on"]);
    expect(p.content).toBe(serializeFrontMatter(p.proposed) + extractFrontMatter(source).body);
  });

  it("keeps existing fields, and returns null when nothing would change", () => {
    const plain = "# Home\n\nNo entities or links here.\n";
    expect(suggestFrontMatter("Home", plain, new Set(["Home"]))).toBeNull();
    const withApis = "---\ntitle: Home\n---\n# Home\n\nUses `GET /v1/ping`.\n";
    const p = suggestFrontMatter("Home", withApis, new Set(["Home"]));
    expect(p).not.toBeNull();
    expect(p!.proposed["title"]).toBe("Home");
    expect(p!.proposed["apis"]).toEqual(["GET /v1/ping"]);
    expect(p!.fields).toEqual(["apis"]);
  });

  it("drops links to unknown pages and self links", () => {
    const source = "# Notes\n\nSee [Gone](Gone.md) and [Self](Notes.md) and [Home](Home.md).\n";
    const p = suggestFrontMatter("Notes", source, new Set(["Notes", "Home"]));
    expect(p).not.toBeNull();
    expect(p!.proposed["depends_on"]).toEqual(["Home"]);
  });
});

describe("opSuggestMetadata (M31)", () => {
  const seedPages = {
    "Orders-API.md":
      "# Orders API\n\nThe orders lookup uses `GET /v1/orders/{id}` and `POST /v1/orders`.\n\nSee [Home](Home.md).\n",
    "Home.md": "# Home\n\nNo entities or links here.\n",
  };

  it("opens one PR that changes only front matter", async () => {
    const { store, fake } = makeFakeStore(seedPages);
    const result = await opSuggestMetadata(store, { author: AUTHOR });
    expect(result.proposals).toHaveLength(1);
    expect(result.pr).not.toBeNull();
    expect(fake.pullsCreated).toHaveLength(1);
    expect(fake.pullsCreated[0]!.base).toBe("main");
    expect(fake.pullsCreated[0]!.head).toMatch(/^wikihub\//);
    expect(fake.pullsCreated[0]!.title).toContain("Suggest front matter");
    const headSha = result.commit!;
    expect(headSha).not.toBeNull();
    const before = seedPages["Orders-API.md"];
    const after = (await store.readFileAt("Orders-API.md", headSha))!;
    expect(after).toBe(
      serializeFrontMatter(result.proposals[0]!.proposed) + extractFrontMatter(before).body,
    );
    expect(await store.readFileAt("Home.md", headSha)).toBe(seedPages["Home.md"]);
    const mainContent = (await store.readFile("Home.md")).content;
    expect(mainContent).toBe(seedPages["Home.md"]);
    const mainOrders = (await store.readFile("Orders-API.md")).content;
    expect(mainOrders).toBe(before);
  });

  it("opens no PR when nothing would change", async () => {
    const { store, fake } = makeFakeStore({ "Home.md": "# Home\n\nNothing to add.\n" });
    const result = await opSuggestMetadata(store, { author: AUTHOR });
    expect(result.proposals).toEqual([]);
    expect(result.pr).toBeNull();
    expect(fake.pullsCreated).toEqual([]);
  });

  it("refuses stores without PR support instead of committing directly", async () => {
    const repo = seedWiki();
    try {
      const local = new LocalFsStore(repo);
      await expect(opSuggestMetadata(local, { author: AUTHOR })).rejects.toMatchObject({
        code: "forbidden",
      });
    } finally {
      rmTree(repo);
    }
  });
});

describe("wikihub impact suggest-metadata (M31 wiring)", () => {
  it("reports a usage-level refusal on a local store", async () => {
    const repo = seedWiki();
    try {
      const { run } = await import("../src/main.js");
      const { captureIo } = await import("../src/output.js");
      const { io, err } = captureIo();
      const code = await run(["impact", "suggest-metadata"], io, {
        NODE_ENV: "test",
        WIKIHUB_REPO: repo,
      } as NodeJS.ProcessEnv);
      expect(code).toBe(EXIT.forbidden);
      expect(err.join(" ")).toContain("pull request");
    } finally {
      rmTree(repo);
    }
  });
});
