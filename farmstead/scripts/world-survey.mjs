import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const water = spawnSync("python", ["scripts/world-water-survey.py"], {
    stdio: "inherit",
});
if (water.error) throw water.error;
if (water.status !== 0)
    throw new Error("Water survey failed with exit " + water.status);
mkdirSync("tmp/world-survey", { recursive: true });
await build({
    entryPoints: ["src/world-grid-survey.ts"],
    outfile: "tmp/world-survey/survey.cjs",
    bundle: true,
    platform: "node",
    format: "cjs",
});
const { surveyWorldGrid } = require("../tmp/world-survey/survey.cjs");
writeFileSync("src/world-grid.json", JSON.stringify(surveyWorldGrid()));
