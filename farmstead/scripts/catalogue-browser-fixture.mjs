import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const ts = require("typescript");

export async function catalogueBrowserFixture(baseUrl) {
    const files = [
        ["../src/materials", "../src/materials.ts"],
        ["../src/forest-resources", "../src/forest-resources.ts"],
        ["./resource-ids", "../src/resource-ids.ts"],
        ["../src/resource-ids", "../src/resource-ids.ts"],
        ["./cell-quality", "../src/cell-quality.ts"],
        ["./format", "format.ts"],
        ["./resource-label", "resource-label.tsx"],
        ["./building-art", "building-art.tsx"],
        ["./ui-kit", "ui-kit.tsx"],
        ["./measured-list", "measured-list.tsx"],
        ["./construction-catalogue", "construction-catalogue.tsx"],
    ];
    const factories = await Promise.all(
        files.map(async ([id, file]) => {
            const source = await readFile(
                new URL("../components/" + file, import.meta.url),
                "utf8",
            );
            const compiled = ts.transpileModule(source, {
                compilerOptions: {
                    target: ts.ScriptTarget.ES2020,
                    module: ts.ModuleKind.CommonJS,
                    jsx: ts.JsxEmit.ReactJSX,
                },
            }).outputText;
            return `${JSON.stringify(id)}: function(require, exports, module) {\n${compiled}\n}`;
        }),
    );
    const [react, reactDom, css] = await Promise.all([
        readFile(
            path.join(
                path.dirname(require.resolve("react/package.json")),
                "umd/react.development.js",
            ),
            "utf8",
        ),
        readFile(
            path.join(
                path.dirname(require.resolve("react-dom/package.json")),
                "umd/react-dom.development.js",
            ),
            "utf8",
        ),
        readFile(new URL("../app/game-ui.css", import.meta.url), "utf8"),
    ]);
    return {
        html: `<!doctype html><html lang="ru"><head><meta charset="utf-8"><base href=${JSON.stringify(baseUrl)}><style>${css}</style></head><body><div id="catalogue-fixture"></div></body></html>`,
        javascript:
            `${react}\n${reactDom}\n` +
            `(() => {
            const jsx = (type, props, key) => React.createElement(type, {...props, key});
            const loaded = {react: React, "react/jsx-runtime": {jsx, jsxs: jsx, Fragment: React.Fragment}};
            const factories = {${factories.join(",\n")}};
            const require = id => {
                if (loaded[id]) return loaded[id];
                if (!factories[id]) throw new Error("Missing fixture module: " + id);
                const module = {exports: {}};
                factories[id](require, module.exports, module);
                return loaded[id] = module.exports;
            };
            const {ConstructionCatalogue} = require("./construction-catalogue");
            const {KitDialog, LocalTabs} = require("./ui-kit");
            window.catalogueEntries = Array.from({length:44}, (_, index) => ({
                id: "fixture-" + (index + 1),
                name: "Проект " + (index + 1) + (index % 7 === 0 ? " — большая мастерская обработки материалов" : ""),
                purpose: index % 7 === 0 ? "Обработка древесины и изготовление инструментов для поселения" : "Производство материалов",
                area: (12 + index) + " м²", materials: index === 0 ? [] : [{id: "timber-8-inch", label: "Строительная древесина: " + index * 100 + " кг"}], personDays: 5 + index,
                blockedReason: (index + 1) % 9 === 0 ? "Недостаточно свободной площади" : null,
            }));
            window.catalogueActions = [];
            const root = ReactDOM.createRoot(document.getElementById("catalogue-fixture"));
            window.renderCatalogue = entries => root.render(
                React.createElement("div", {className:"hex-game"},
                    React.createElement(KitDialog, {title:"Каталог: 44 чертежа", onClose:()=>{}},
                        React.createElement(LocalTabs, {values:["Строить","Постройки","Запасы","Участок"], selected:"Строить", onSelect:()=>{}}),
                        React.createElement("div", {className:"kit-dialog-body"},
                            React.createElement("p", {className:"kit-caption"}, "Материалы и доставка — автоматически из общей очереди."),
                            React.createElement(ConstructionCatalogue, {entries, onEstimate:id=>window.catalogueActions.push({type:"estimate",id}), onBuild:id=>window.catalogueActions.push({type:"build",id})})
                        )
                    )
                )
            );
            window.renderCatalogue(window.catalogueEntries);
        })();`,
    };
}

export async function verifyLargeCatalogue({
    cdp,
    evaluate,
    waitFor,
    click,
    check,
    shot,
    baseUrl,
}) {
    const fixture = await catalogueBrowserFixture(baseUrl);
    await cdp("Page.navigate", { url: baseUrl });
    await waitFor(
        "location.protocol==='http:' && document.readyState==='complete'",
    );
    const frame = await cdp("Page.getFrameTree");
    await cdp("Page.setDocumentContent", {
        frameId: frame.frameTree.frame.id,
        html: fixture.html,
    });
    await evaluate(fixture.javascript);
    await waitFor(
        "Boolean(document.querySelector('dialog[open] .catalogue-viewport > .kit-list .building-choice'))",
    );
    await waitFor(
        "[...document.querySelectorAll('dialog img')].every(image=>image.complete && image.naturalWidth>0)",
    );
    assert.equal(
        await evaluate(
            "document.querySelectorAll('dialog input[type=search]').length",
        ),
        0,
    );
    const firstPageCounts = [];
    const pageCounts = [];
    for (const [width, height] of [
        [768, 1024],
        [600, 800],
    ]) {
        await cdp("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await new Promise((resolve) => setTimeout(resolve, 150));
        await evaluate("window.renderCatalogue(window.catalogueEntries)");
        await waitFor(
            "document.querySelector('.catalogue-viewport > .kit-pagination span').textContent.trim() !== '1 / 1'",
        );
        while (
            await evaluate(
                "Boolean(document.querySelector('.catalogue-viewport > .kit-pagination [aria-label=\"Предыдущая страница\"]')) && !document.querySelector('.catalogue-viewport > .kit-pagination [aria-label=\"Предыдущая страница\"]').disabled",
            )
        )
            await click(
                '.catalogue-viewport > .kit-pagination [aria-label="Предыдущая страница"]',
            );
        const seen = [];
        for (let page = 0; page < 44; page++) {
            const names = await evaluate(
                "[...document.querySelectorAll('.catalogue-viewport > .kit-list h3')].map(e=>e.textContent)",
            );
            assert.ok(names.length >= 1);
            if (page === 0) {
                firstPageCounts.push(names.length);
                pageCounts.push(
                    await evaluate(
                        "Number(document.querySelector('.catalogue-viewport > .kit-pagination span').textContent.trim().split(' / ')[1])",
                    ),
                );
                assert.ok(
                    names.length > 2 && names.length < 44,
                    "Page capacity must come from available space",
                );
                await shot(`catalogue-44-${width}`);
            }
            seen.push(...names);
            await check(`${width}x${height} catalogue of 44, page ${page + 1}`);
            if (names.includes("Проект 9"))
                assert.ok(
                    await evaluate(
                        "document.querySelector('.catalogue-viewport > .kit-list [aria-label=\"Построить: Проект 9\"]').disabled",
                    ),
                );
            const next = await evaluate(
                "!document.querySelector('.catalogue-viewport > .kit-pagination [aria-label=\"Следующая страница\"]').disabled",
            );
            if (!next) break;
            await click(
                '.catalogue-viewport > .kit-pagination [aria-label="Следующая страница"]',
            );
        }
        assert.equal(
            seen.length,
            44,
            "Every blueprint must be reachable exactly once",
        );
        assert.equal(new Set(seen).size, 44);
        await click(
            '.catalogue-viewport > .kit-list [aria-label="Смета: Проект 44"]',
        );
        await click(
            '.catalogue-viewport > .kit-list [aria-label="Построить: Проект 44"]',
        );
        assert.deepEqual(await evaluate("window.catalogueActions.slice(-2)"), [
            { type: "estimate", id: "fixture-44" },
            { type: "build", id: "fixture-44" },
        ]);
        for (const size of [1, 0]) {
            await evaluate(
                `window.renderCatalogue(window.catalogueEntries.slice(0, ${size}))`,
            );
            await waitFor(
                `document.querySelectorAll('.catalogue-viewport > .kit-list .building-choice').length===${size} && document.querySelector('.catalogue-viewport > .kit-pagination span').textContent.trim()==='1 / 1'`,
            );
            assert.ok(
                await evaluate(
                    "[...document.querySelectorAll('.catalogue-viewport > .kit-pagination button')].every(button=>button.disabled)",
                ),
            );
            await check(`${width}x${height} catalogue with ${size} entries`);
            if (size === 0 && width === 600) await shot("pagination-empty-600");
        }
        await evaluate("window.renderCatalogue(window.catalogueEntries)");
        await waitFor(
            "document.querySelector('.catalogue-viewport > .kit-pagination span').textContent.trim().startsWith('1 / ') && document.querySelector('.catalogue-viewport > .kit-list h3')?.textContent.startsWith('Проект 1 ')",
        );
    }
    assert.ok(
        firstPageCounts[0] > firstPageCounts[1] ||
            pageCounts[0] < pageCounts[1],
        "Resizing must adapt pagination to measured row heights and available space",
    );
}
