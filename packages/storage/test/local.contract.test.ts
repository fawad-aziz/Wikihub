import { beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { mkdtemp } from "node:fs/promises";
import { LocalFsStore } from "../src/index.js";
import { storeContract } from "../src/contract.js";

let root: string;

function git(...args: string[]): void {
  execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
}

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "wikihub-store-"));
  git("init", "-b", "main");
  git("config", "user.name", "Seed");
  git("config", "user.email", "seed@x.io");
  writeFileSync(path.join(root, "Home.md"), "# Home\n\nWelcome to the sample wiki.\n");
  mkdirSync(path.join(root, "Setup-Guide"), { recursive: true });
  writeFileSync(path.join(root, "Setup-Guide/Windows.md"), "# Windows\n\nSetup steps.\n");
  git("add", "-A");
  git("commit", "-m", "Seed wiki");
});

afterAll(() => {
  if (existsSync(root)) rmSync(root, { recursive: true, force: true });
});

storeContract("LocalFsStore", () => new LocalFsStore(root));
