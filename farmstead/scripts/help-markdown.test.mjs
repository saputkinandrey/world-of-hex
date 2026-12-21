import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const output = new URL(
    "../tmp/help-renderer-tests/renderer.mjs",
    import.meta.url,
);
await mkdir(new URL(".", output), { recursive: true });
const source = await readFile(
    new URL("../components/help-markdown.tsx", import.meta.url),
    "utf8",
);
await writeFile(
    output,
    ts.transpileModule(source, {
        compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            jsx: ts.JsxEmit.ReactJSX,
        },
    }).outputText,
);
const { parseHelpMarkdown, HelpPassage } = await import(output.href);
const fixture = await readFile(
    new URL("fixtures/help-markdown.md", import.meta.url),
    "utf8",
);
const blocks = parseHelpMarkdown(fixture);
const render = (block) =>
    renderToStaticMarkup(createElement(HelpPassage, { block }));
const html = blocks.map(render).join("");

test("Markdown preserves heading hierarchy, inline formatting and reference links", () => {
    assert.match(html, /<h2>Article<\/h2>/);
    assert.match(html, /<h3>Formatting<\/h3>/);
    assert.match(html, /<strong>bold<\/strong>/);
    assert.match(html, /<em>emphasis<\/em>/);
    assert.match(html, /<del>removed<\/del>/);
    assert.match(html, /<code>\*\*literal\*\*<\/code>/);
    assert.match(
        html,
        /<a href="https:\/\/example.com\/guide" target="_blank" rel="noreferrer">a reference<\/a>/,
    );
});

test("Markdown renders ordered and nested lists, quotations and fenced code", () => {
    assert.match(
        html,
        /<ol>[\s\S]*<ul>[\s\S]*Nested[\s\S]*<\/ul>[\s\S]*<\/ol>/,
    );
    assert.match(
        html,
        /<blockquote>[\s\S]*<strong>emphasis<\/strong>[\s\S]*<\/blockquote>/,
    );
    assert.match(
        html,
        /<pre><code class="language-text">\*\*not bold\*\*\n&lt;tag&gt;/,
    );
});

test("GFM tables retain alignment and escaped pipes beside their heading and explanation", () => {
    const table = blocks.find((block) => render(block).includes("<table>"));
    assert.ok(table);
    const pageUnit = render(table);
    assert.match(pageUnit, /<h3>Measures<\/h3>/);
    assert.match(pageUnit, /The explanation belongs with this table/);
    assert.match(pageUnit, /Wood \| planks/);
    assert.match(pageUnit, /text-align:right/);
    assert.match(pageUnit, /<strong>54<\/strong>/);
});

test("pagination preserves document-wide footnote numbering, unique IDs and all backlink targets", () => {
    const document = parseHelpMarkdown(
        "First[^a].\n\nSecond[^пример], repeated[^a].\n\n[^a]: Alpha.\n[^пример]: Beta.",
    );
    const output = document.map(render).join("");
    assert.deepEqual(
        [...output.matchAll(/data-footnote-ref="true"[^>]*>(.*?)<\/a>/g)].map(
            (match) => match[1],
        ),
        ["1", "2", "1"],
    );
    assert.equal((output.match(/class="footnotes"/g) ?? []).length, 1);
    const ids = [...output.matchAll(/\bid="([^"]+)"/g)].map(
        (match) => match[1],
    );
    assert.equal(new Set(ids).size, ids.length);
    for (const [, target] of output.matchAll(/href="#([^"]+)"/g)) {
        assert.ok(ids.includes(target), "Missing target: " + target);
        assert.equal(
            document.filter((block) => block.anchorIds.includes(target)).length,
            1,
        );
    }
});
