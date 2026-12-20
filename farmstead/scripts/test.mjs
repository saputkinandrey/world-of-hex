import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";

const require = createRequire(import.meta.url);
mkdirSync(new URL("../tmp/commonjs", import.meta.url), { recursive: true });
writeFileSync(
    new URL("../tmp/commonjs/package.json", import.meta.url),
    '{"type":"commonjs"}\n',
);
for (const args of [
    [require.resolve("typescript/bin/tsc"), "-p", "tsconfig.test.json"],
    [
        "--test",
        "scripts/container-inventory.test.mjs",
        "scripts/settlement.test.mjs",
        "scripts/mobility.test.mjs",
        "scripts/simulation-worker.test.mjs",
        "scripts/resource-index.test.mjs",
        "scripts/projects.test.mjs",
        "scripts/dugout.test.mjs",
        "scripts/metric-amounts.test.mjs",
        "scripts/resource-processes.test.mjs",
        "scripts/site-construction.test.mjs",
        "scripts/retrospective-fixes.test.mjs",
        "scripts/personal-consumption.test.mjs",
        "scripts/resident-card.test.mjs",
        "scripts/grain-portions.test.mjs",
        "scripts/site-objects.test.mjs",
        "scripts/work-section.test.mjs",
        "scripts/resource-section.test.mjs",
        "scripts/field-section.test.mjs",
        "scripts/food-section.test.mjs",
        "scripts/journal-section.test.mjs",
        "scripts/audit-fixes.test.mjs",
        "scripts/field-output-lifecycle.test.mjs",
    ],
]) {
    const result = spawnSync(process.execPath, args, {
        cwd: new URL("../", import.meta.url),
        stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
}
