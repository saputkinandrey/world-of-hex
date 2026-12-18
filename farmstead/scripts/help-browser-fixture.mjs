import { build } from "esbuild";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";

const output = await build({
    entryPoints: [
        fileURLToPath(new URL("fixtures/help-browser.tsx", import.meta.url)),
    ],
    bundle: true,
    write: false,
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
        {
            name: "count-document-preparations",
            setup(builder) {
                builder.onLoad(
                    { filter: /help-markdown\.tsx$/ },
                    async ({ path }) => {
                        const source = await readFile(path, "utf8");
                        return {
                            loader: "tsx",
                            contents:
                                source.replace(
                                    "export function parseHelpMarkdown(",
                                    "function prepareDocument(",
                                ) +
                                `
                    let builds = 0, milliseconds = 0;
                    export function parseHelpMarkdown(markdown: string): HelpBlock[] {
                        const start = performance.now();
                        const result = prepareDocument(markdown);
                        milliseconds += performance.now() - start;
                        builds++;
                        requestAnimationFrame(() => {
                            const count = document.querySelector('[data-testid="preparations"]');
                            const time = document.querySelector('[data-testid="preparation-time"]');
                            if(count) count.textContent = String(builds);
                            if(time) time.textContent = milliseconds.toFixed(2);
                        });
                        return result;
                    }
                `,
                        };
                    },
                );
            },
        },
    ],
});
const styles = (
    await Promise.all(
        ["globals.css", "game-ui.css"].map((name) =>
            readFile(new URL("../app/" + name, import.meta.url), "utf8"),
        ),
    )
).join("\n");
const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><base href="http://127.0.0.1:3007/"><style>${styles}</style></head><body><div id="fixture"></div><script src="http://127.0.0.1:3017/fixture.js"></script></body></html>`;
createServer((request, response) => {
    response.setHeader(
        "Content-Type",
        request.url === "/fixture.js"
            ? "text/javascript; charset=utf-8"
            : "text/html; charset=utf-8",
    );
    response.end(
        request.url === "/fixture.js" ? output.outputFiles[0].contents : html,
    );
}).listen(3017, "127.0.0.1", () =>
    console.log("Help fixture: http://127.0.0.1:3017/"),
);
