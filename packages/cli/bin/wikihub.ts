#!/usr/bin/env tsx
import { pathToFileURL } from "node:url";
import { defaultIo, run } from "../src/index.js";

const isDirectRun =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  run(process.argv.slice(2), defaultIo).then((code) => {
    process.exitCode = code;
  });
}
