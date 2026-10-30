// M22: read-only banner and save refusal while GitHub is down (NF-08).
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { NetworkStoreError, type WikiStore } from "@wikihub/storage";
import { makeFakeStore } from "../../../packages/storage/test/github-fake";
import { performSave } from "../src/lib/actions";
import { signSession } from "../src/lib/auth";
import { resetLog, setLogSink } from "../src/lib/log";
import { ReadOnlyBanner } from "../src/components/ReadOnlyBanner";
import { ResilientStore } from "../src/lib/resilient";

const SECRET = "test-secret";
const CONTRIBUTOR_GROUP = "g-00000000-0000-0000-0000-000000000002";

const cookie =
  "wikihub_session=" +
  signSession(
    {
      userId: "test-user",
      name: "Test User",
      email: "test@example.com",
      groups: [CONTRIBUTOR_GROUP],
    },
    SECRET,
  );

const env = { NODE_ENV: "test", WIKIHUB_SESSION_SECRET: SECRET } as NodeJS.ProcessEnv;

/** Wraps a store with a `down` switch that throws transient errors. */
function withOutage(store: WikiStore): { store: WikiStore; setDown: (down: boolean) => void } {
  let down = false;
  const fail = (): void => {
    if (down) throw new NetworkStoreError("GitHub API unreachable: connection reset");
  };
  return {
    store: {
      capabilities: store.capabilities,
      head: async () => {
        fail();
        return store.head();
      },
      listFiles: async () => {
        fail();
        return store.listFiles();
      },
      readFile: async (p: string) => {
        fail();
        return store.readFile(p);
      },
      readBinary: async (p: string) => {
        fail();
        return store.readBinary(p);
      },
      readFileAt: async (p: string, s: string) => {
        fail();
        return store.readFileAt(p, s);
      },
      writeFiles: async (c) => {
        fail();
        return store.writeFiles(c);
      },
      deleteFiles: async (p: string[], o: Parameters<WikiStore["deleteFiles"]>[1]) => {
        fail();
        return store.deleteFiles(p, o);
      },
      log: async (o?: Parameters<WikiStore["log"]>[0]) => {
        fail();
        return store.log(o);
      },
    },
    setDown: (value: boolean) => {
      down = value;
    },
  };
}

describe("read-only fallback", () => {
  beforeEach(() => {
    resetLog();
    setLogSink(() => {}); // keep store.degraded log lines off the test output
  });

  it("renders a status banner that says saving is disabled", () => {
    render(<ReadOnlyBanner />);
    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent(/unreachable/);
    expect(banner).toHaveTextContent(/read-only/);
  });

  it("refuses saves with a 503 read-only reason while the store is degraded", async () => {
    const made = makeFakeStore({
      "Home.md": "original body",
      "wikihub.config.json": JSON.stringify({ roles: { contributor: CONTRIBUTOR_GROUP } }),
    });
    const flaky = withOutage(made.store);
    const resilient = new ResilientStore(flaky.store);

    // Warm the wrapper snapshot (head, file list, page and role config) so
    // the degraded store can still resolve the actor after the outage.
    await resilient.head();
    await resilient.listFiles();
    const home = await resilient.readFile("Home.md");
    await resilient.readFile("wikihub.config.json");
    flaky.setDown(true);
    expect(resilient.storeStatus?.()).toBe("live"); // degrades on the next failing call

    const result = await performSave(resilient, env, cookie, {
      ref: "Home",
      content: "edited body",
      ifSha: home.sha,
    });
    expect(result).toMatchObject({ ok: false, status: 503 });
    if ("reason" in result) expect(result.reason).toContain("unreachable");
    expect(resilient.storeStatus?.()).toBe("degraded");
  });
});
