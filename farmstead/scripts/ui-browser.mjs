import { spawn } from "node:child_process";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { verifyLargeCatalogue } from "./catalogue-browser-fixture.mjs";
const root = process.cwd();
const FIELD_MODULE_SQUARE_METERS = 4000;
const output = path.join(root, "farmstead/tmp/ui-review");
await mkdir(output, { recursive: true });
const profile = path.join(output, "browser-" + Date.now());
const browser = spawn(
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    [
        "--headless",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--disable-sync",
        "--disable-extensions",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        "about:blank",
    ],
    { windowsHide: true, stdio: "ignore" },
);
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let socket;
let id = 0;
const pending = new Map();
const runtimeErrors = [];
const findings = [];
try {
    let port;
    for (let attempt = 0; attempt < 100; attempt++) {
        try {
            port = Number(
                (
                    await readFile(
                        path.join(profile, "DevToolsActivePort"),
                        "utf8",
                    )
                ).split("\n")[0],
            );
            break;
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
            await delay(100);
        }
    }
    assert.ok(port, "Chrome debugging port did not open");
    const pages = await (
        await fetch(`http://127.0.0.1:${port}/json/list`)
    ).json();
    socket = new WebSocket(
        pages.find((page) => page.type === "page").webSocketDebuggerUrl,
    );
    await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", reject, { once: true });
    });
    socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data);
        if (message.id) {
            const entry = pending.get(message.id);
            if (entry) {
                pending.delete(message.id);
                message.error
                    ? entry.reject(new Error(JSON.stringify(message.error)))
                    : entry.resolve(message.result);
            }
        } else if (message.method === "Runtime.exceptionThrown")
            runtimeErrors.push(
                message.params.exceptionDetails.exception?.description ??
                    message.params.exceptionDetails.text,
            );
    });
    const cdp = (method, params = {}) =>
        new Promise((resolve, reject) => {
            const request = ++id;
            pending.set(request, { resolve, reject });
            socket.send(JSON.stringify({ id: request, method, params }));
        });
    const evaluate = async (expression) => {
        const result = await cdp("Runtime.evaluate", {
            expression,
            returnByValue: true,
            awaitPromise: true,
        });
        if (result.exceptionDetails)
            throw new Error(
                result.exceptionDetails.exception?.description ??
                    result.exceptionDetails.text,
            );
        return result.result.value;
    };
    const waitFor = async (expression) => {
        for (let attempt = 0; attempt < 160; attempt++) {
            if (await evaluate(expression)) return;
            await delay(100);
        }
        throw new Error("Timeout waiting for " + expression);
    };
    const click = async (selector) => {
        assert.ok(
            await evaluate(
                `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e || e.disabled) return false; e.click(); return true; })()`,
            ),
            "Missing or disabled: " + selector,
        );
        await delay(100);
    };
    const tab = async (label) => {
        assert.ok(
            await evaluate(
                `(() => { const e = [...document.querySelectorAll('.hex-navigation button')].find(e => e.textContent.trim() === ${JSON.stringify(label)}); if (!e) return false; e.click(); return true; })()`,
            ),
        );
        await delay(100);
    };
    const check = async (label) => {
        await waitFor(
            "[...document.querySelectorAll('.building-art')].every(image => image.complete && image.naturalWidth > 0)",
        );
        await waitFor(
            "[...document.querySelectorAll('.resource-icon')].every(image => image.complete && image.naturalWidth > 0 && image.naturalHeight > 0)",
        );
        const result = await evaluate(`(() => {
            const scopes = [...document.querySelectorAll('.hex-content,.hex-screen,dialog[open],dialog[open] .kit-dialog-body')].filter(e => e.checkVisibility({visibilityProperty:true}));
            const overflows = scopes.filter(e => e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2).map(e => ({ class: e.className, height: e.clientHeight, scroll: e.scrollHeight, width: e.clientWidth, scrollWidth: e.scrollWidth }));
            const controls = [...document.querySelectorAll('button,input,select')].filter(e => e.checkVisibility({visibilityProperty:true}) && !e.closest('.world-grid') && (!document.querySelector('dialog[open]') || e.closest('dialog[open]')));
            const clipped = controls.filter(e => { const r = e.getBoundingClientRect(); const p = e.closest('.kit-dialog-body,.hex-content'); const pr = p?.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.left < -1 || r.top < -1 || (pr && (r.bottom > pr.bottom + 1 || r.top < pr.top - 1)); }).map(e => e.getAttribute('aria-label') || e.textContent.trim());
            const scrollbars = [...document.querySelectorAll('*')].filter(e => e.checkVisibility({visibilityProperty:true}) && ['auto','scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map(e => e.className);
            const paginationErrors = [...document.querySelectorAll('.kit-pagination')].filter(e=>e.checkVisibility({visibilityProperty:true})).flatMap(e=>{
                const values = e.querySelector('span')?.textContent.trim().split(' / ');
                if (!values) return ['Invalid page counter'];
                const page = Number(values[0]), count = Number(values[1]);
                const previous = e.querySelector('[aria-label="Предыдущая страница"]'), next = e.querySelector('[aria-label="Следующая страница"]');
                return values.length !== 2 || !Number.isInteger(page) || !Number.isInteger(count) || page < 1 || page > count || previous.disabled !== (page === 1) || next.disabled !== (page === count) ? [e.textContent.trim()] : [];
            });
            return { overflows, clipped, scrollbars, paginationErrors, bodyOverflow: document.documentElement.scrollHeight > innerHeight + 1 };
        })()`);
        if (
            result.overflows.length ||
            result.clipped.length ||
            result.scrollbars.length ||
            result.paginationErrors.length ||
            result.bodyOverflow
        )
            findings.push({ label, ...result });
    };
    const shot = async (name) => {
        const result = await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: false,
        });
        await writeFile(
            path.join(output, name + ".png"),
            Buffer.from(result.data, "base64"),
        );
    };
    await cdp("Runtime.enable");
    await cdp("Page.enable");
    if (!process.argv.includes("--catalogue-only")) {
        await cdp("Page.addScriptToEvaluateOnNewDocument", {
            source: "Object.defineProperty(Crypto.prototype, 'getRandomValues', { value: function(array) { array.fill(398971269); return array; } }); window.hexWorkerMessages=0; const OriginalWorker=window.Worker; window.Worker=class extends OriginalWorker { postMessage(...args) { window.hexWorkerMessages++; return super.postMessage(...args); } };",
        });
        await cdp("Emulation.setDeviceMetricsOverride", {
            width: 768,
            height: 1024,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await cdp("Page.navigate", {
            url:
                process.env.HEX_UI_BASE_URL ??
                "http://127.0.0.1:3007/#territory",
        });
        await waitFor(
            `document.querySelectorAll('.world-cell').length === 400 && !document.querySelector('.hex-footer button').disabled`,
        );
        await evaluate("document.fonts.ready.then(() => true)");
        await delay(300);
        await waitFor(
            "document.querySelector('.world-marker img[src=\"/buildings/rustic/caravan.png\"]')?.complete",
        );
        await shot("map-768");
        const selectedBeforePan = await evaluate(
            "document.querySelector('.world-cell[aria-pressed=true]').dataset.tile",
        );
        await click('[aria-label="Увеличить карту"]');
        const mapBox = await evaluate(
            "(() => { const r=document.querySelector('.world-map-viewport').getBoundingClientRect(); return { x:r.x+r.width/2,y:r.y+r.height/2 }; })()",
        );
        await cdp("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x: mapBox.x,
            y: mapBox.y,
            button: "left",
            buttons: 1,
            clickCount: 1,
        });
        await cdp("Input.dispatchMouseEvent", {
            type: "mouseMoved",
            x: mapBox.x + 80,
            y: mapBox.y + 50,
            button: "left",
            buttons: 1,
        });
        await cdp("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: mapBox.x + 80,
            y: mapBox.y + 50,
            button: "left",
            buttons: 0,
            clickCount: 1,
        });
        await delay(100);
        assert.equal(
            await evaluate(
                "document.querySelector('.world-cell[aria-pressed=true]').dataset.tile",
            ),
            selectedBeforePan,
            "Panning must not select another cell",
        );
        assert.ok(
            await evaluate(
                "document.querySelector('.world-camera').style.transform.includes('80px')",
            ),
            "Map did not pan",
        );
        await click('[aria-label="Показать весь участок"]');
        assert.equal(
            await evaluate("window.hexWorkerMessages"),
            1,
            "Map movement must not dispatch simulation work",
        );
        assert.ok(
            await evaluate(
                "[...document.images].every(image=>new URL(image.src).origin===location.origin && ['/ui-kit/','/buildings/','/resource-icons/','/characters/'].some(path=>new URL(image.src).pathname.startsWith(path)))",
            ),
            "Unexpected artwork outside the imported asset directories",
        );

        if (process.env.HEX_UI_LAYOUT) {
            await cdp("Emulation.setDeviceMetricsOverride", {
                width: 600,
                height: 960,
                deviceScaleFactor: 1,
                mobile: false,
            });
            await delay(200);
            console.log(
                await evaluate(
                    `JSON.stringify({ viewport:[innerWidth,innerHeight],root:{height:document.querySelector('.hex-game').getBoundingClientRect().height,rows:getComputedStyle(document.querySelector('.hex-game')).gridTemplateRows},children:[...document.querySelector('.hex-game').children].map(e=>({tag:e.tagName,cls:e.className,display:getComputedStyle(e).display,area:getComputedStyle(e).gridArea,rect:[e.getBoundingClientRect().top,e.getBoundingClientRect().height]}))})`,
                ),
            );
            await shot("layout-600");
        }

        for (const [width, height] of [
            [768, 1024],
            [768, 900],
            [600, 960],
            [600, 800],
        ]) {
            await cdp("Emulation.setDeviceMetricsOverride", {
                width,
                height,
                deviceScaleFactor: 1,
                mobile: false,
            });
            await delay(100);
            for (const label of [
                "Карта",
                "Жители",
                "Работы",
                "Ресурсы",
                "Поля",
                "Пища",
                "Журнал",
                "Справка",
            ]) {
                await tab(label);
                await check(`${width}x${height} ${label}`);
                if (
                    [
                        "Работы",
                        "Ресурсы",
                        "Поля",
                        "Пища",
                        "Журнал",
                        "Справка",
                    ].includes(label)
                )
                    assert.ok(
                        await evaluate(
                            "[...document.querySelectorAll('.hex-content .kit-pagination')].some(e=>e.checkVisibility({visibilityProperty:true}))",
                        ),
                        `${label} keeps its pagination visible`,
                    );
                if (label === "Справка" && width === 600 && height === 800) {
                    const beforeHelp = await evaluate(
                        "window.hexWorkerMessages",
                    );
                    const sections = await evaluate(
                        "[...document.querySelector('[aria-label=\"Раздел справки\"]').options].map(option=>option.value)",
                    );
                    for (const section of sections) {
                        await evaluate(
                            `(() => {const select=document.querySelector('[aria-label="Раздел справки"]');select.value=${JSON.stringify(section)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`,
                        );
                        await delay(100);
                        const text = [];
                        const links = [];
                        const pageCount = await evaluate(
                            "Number(document.querySelector('.help-pages > .kit-pagination span').textContent.trim().split(' / ')[1])",
                        );
                        for (let page = 0; page < pageCount; page++) {
                            await check(
                                `help ${section}, page ${page + 1}, 600x800`,
                            );
                            if (section === "units") {
                                assert.ok(
                                    await evaluate(
                                        "[...document.querySelectorAll('.help-pages > .kit-list table')].every(table=>{ const passage=table.closest('section'); return passage.querySelector('h3') && passage.querySelector('p'); })",
                                    ),
                                    "Each trade table keeps its heading and explanation on the same page",
                                );
                                if (page === 0) {
                                    assert.ok(
                                        await evaluate(
                                            "Boolean(document.querySelector('.help-pages > .kit-list h2'))",
                                        ),
                                    );
                                    await shot("trade-article-reading-600");
                                }
                            }
                            text.push(
                                await evaluate(
                                    "document.querySelector('.help-pages > .kit-list').textContent",
                                ),
                            );
                            links.push(
                                ...(await evaluate(
                                    "[...document.querySelectorAll('.help-pages > .kit-list a')].map(a=>a.href)",
                                )),
                            );
                            const next =
                                '.help-pages > .kit-pagination [aria-label="Следующая страница"]';
                            if (
                                await evaluate(
                                    `document.querySelector('${next}').disabled`,
                                )
                            )
                                break;
                            await click(next);
                        }
                        assert.ok(text.join("").trim().length > 0);
                        if (section === "work")
                            assert.ok(text.join("").includes("0,25 трудодня"));
                        if (section === "calendar") {
                            assert.ok(text.join("").includes("5 недель роста"));
                            assert.ok(text.join("").includes("неделя 8"));
                        }
                        if (section === "units") {
                            for (const term of [
                                "Драхма",
                                "Медимн",
                                "Метрет",
                                "Поштучный учёт",
                            ])
                                assert.ok(text.join("").includes(term));
                            assert.equal(new Set(links).size, 3);
                            await shot("trade-article-600");
                        }
                        if (section === "units")
                            assert.ok(
                                text.join("").includes("0,625 кг") &&
                                    text.join("").includes("2,5 кг"),
                            );
                    }
                    assert.equal(
                        await evaluate("window.hexWorkerMessages"),
                        beforeHelp,
                    );
                }
                if (label === "Жители") {
                    assert.equal(
                        await evaluate(
                            "document.querySelectorAll('.population-item').length",
                        ),
                        5,
                    );
                    if (width === 600 && height === 800)
                        await shot("population-600");
                    const messagesBeforeFamily = await evaluate(
                        "window.hexWorkerMessages",
                    );
                    await evaluate(
                        "[...document.querySelectorAll('.hex-content [role=tab]')].find(e=>e.textContent==='Семьи').click()",
                    );
                    await waitFor(
                        "Boolean(document.querySelector('.family-heading'))",
                    );
                    const familyLabel = await evaluate(
                        "document.querySelector('.family-heading').getAttribute('aria-label')",
                    );
                    const expectedMembers = Number(
                        familyLabel.match(/, (\d+) жителей$/)[1],
                    );
                    await click(".family-heading");
                    await waitFor(
                        "document.querySelector('.family-heading').getAttribute('aria-expanded')==='true'",
                    );
                    const memberSelector =
                        ".family-roster > .measured-list > .kit-list .family-member";
                    const firstMembers = await evaluate(
                        `Array.from(document.querySelectorAll('${memberSelector}'), e=>e.textContent)`,
                    );
                    const allMembers = [];
                    for (
                        let memberPage = 0;
                        memberPage < expectedMembers;
                        memberPage++
                    ) {
                        await waitFor(
                            "[...document.querySelectorAll('.resident-sprite img')].every(image=>image.complete && image.naturalWidth>0)",
                        );
                        const people = await evaluate(
                            `Array.from(document.querySelectorAll('${memberSelector}'), e=>({id:e.dataset.resident,name:e.querySelector('strong').textContent,profession:e.querySelector('.resident-profession').textContent}))`,
                        );
                        assert.ok(
                            people.length > 0 &&
                                people.every(
                                    (person) =>
                                        person.name && person.profession,
                                ),
                        );
                        allMembers.push(...people.map((person) => person.id));
                        await check(
                            `${width}x${height} expanded family, page ${memberPage + 1}`,
                        );
                        if (memberPage === 0)
                            await shot(`family-expanded-${width}-${height}`);
                        const nextMember =
                            '.family-roster > .measured-list > .kit-pagination [aria-label="Следующая страница"]';
                        if (
                            await evaluate(
                                `document.querySelector('${nextMember}').disabled`,
                            )
                        )
                            break;
                        await click(nextMember);
                    }
                    assert.equal(allMembers.length, expectedMembers);
                    assert.equal(new Set(allMembers).size, expectedMembers);
                    await click(".family-heading");
                    assert.equal(
                        await evaluate(
                            "document.querySelectorAll('.family-roster').length",
                        ),
                        0,
                    );
                    await click(".family-heading");
                    await delay(100);
                    assert.deepEqual(
                        await evaluate(
                            `Array.from(document.querySelectorAll('${memberSelector}'), e=>e.textContent)`,
                        ),
                        firstMembers,
                    );
                    assert.equal(
                        await evaluate("window.hexWorkerMessages"),
                        messagesBeforeFamily,
                    );
                    await click(".family-heading");
                    await evaluate(
                        "[...document.querySelectorAll('.hex-content [role=tab]')].find(e=>e.textContent==='Жители').click()",
                    );
                }
                if (width === 600 && height === 960 && label === "Карта")
                    await shot("map-600");
            }
            await tab("Карта");
            await click(".hex-cell-summary .kit-action-row button:first-child");
            await check(`${width}x${height} build choices`);
            assert.deepEqual(
                await evaluate(
                    "[...document.querySelectorAll('.catalogue-viewport > .kit-list .building-art')].map(image=>image.getAttribute('src'))",
                ),
                [
                    "/buildings/rustic/semi-dugout.png",
                    "/buildings/european/building3.png",
                    "/buildings/rustic/wooden-granary.png",
                ],
            );

            assert.equal(
                await evaluate(
                    "document.querySelectorAll('dialog input[type=search]').length",
                ),
                0,
            );
            assert.deepEqual(
                await evaluate(
                    "[...document.querySelectorAll('.catalogue-viewport > .kit-list [aria-label^=\"Построить:\"]')].map(e=>e.getAttribute('aria-label'))",
                ),
                [
                    "Построить: Полуземлянка",
                    "Построить: Деревянный дом",
                    "Построить: Деревянный амбар",
                    "Построить: Поле · 1 акр",
                ],
            );
            assert.equal(
                await evaluate(
                    "[...document.querySelectorAll('dialog .kit-pagination')].filter(e=>e.checkVisibility({visibilityProperty:true})).length",
                ),
                1,
                "Construction catalogue uses the same persistent pagination as other lists",
            );
            assert.ok(
                await evaluate(
                    "document.querySelector('.catalogue-viewport > .kit-pagination span').textContent.trim()==='1 / 1' && [...document.querySelectorAll('.catalogue-viewport > .kit-pagination button')].every(button=>button.disabled)",
                ),
            );
            assert.equal(
                await evaluate(
                    "[...document.querySelectorAll('.catalogue-viewport > .kit-list .building-choice-actions button')].filter(e=>e.getBoundingClientRect().height >= 44).length",
                ),
                8,
                "Catalogue actions retain tablet-sized hit targets",
            );
            if (width === 768 && height === 1024) await shot("build-768");
            if (width === 600 && height === 800) await shot("build-600");
            await evaluate(
                "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Объекты').click()",
            );
            await delay(100);
            await check(`${width}x${height} empty buildings pagination`);
            assert.ok(
                await evaluate(
                    "document.querySelector('dialog .kit-pagination span').textContent.trim()==='1 / 1' && [...document.querySelectorAll('dialog .kit-pagination button')].every(button=>button.disabled)",
                ),
            );
            await evaluate(
                "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Строить').click()",
            );
            await delay(100);
            await click('[aria-label="Смета: Полуземлянка"]');
            await check(`${width}x${height} building estimate`);
            assert.ok(
                await evaluate(
                    "document.querySelector('dialog .building-art')?.getAttribute('src') === '/buildings/rustic/semi-dugout.png'",
                ),
            );

            await evaluate(
                "[...document.querySelectorAll('dialog button')].find(e=>e.textContent==='Назад').click()",
            );
            await click('[aria-label="Смета: Деревянный дом"]');
            await check(`${width}x${height} illustrated wooden house estimate`);
            assert.ok(
                await evaluate(
                    "document.querySelector('dialog .building-art')?.getAttribute('src') === '/buildings/european/building3.png'",
                ),
            );
            if (width === 600 && height === 800)
                await shot("wooden-house-art-600");
            await click('[aria-label="Закрыть карточку"]');
            await click(
                ".hex-cell-summary .kit-action-row button:nth-child(2)",
            );
            await check(`${width}x${height} inventory`);
            await evaluate(
                "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Резервы').click()",
            );
            await delay(100);
            await check(`${width}x${height} reservations`);
            assert.equal(
                await evaluate(
                    "document.querySelector('dialog input[aria-label^=\"Целевой запас\"]').type",
                ),
                "range",
            );
            await click('[aria-label^="Увеличить: Целевой запас"]');
            assert.equal(
                await evaluate(
                    "Number(document.querySelector('dialog input[type=range]').value)",
                ),
                1,
            );
            if (width === 768 && height === 1024) {
                assert.ok(
                    await evaluate(
                        "document.querySelector('dialog output').textContent.includes('30 кг')",
                    ),
                );
                await evaluate(
                    "[...document.querySelectorAll('dialog button')].find(e=>e.textContent==='Сохранить резервацию').click()",
                );
                await waitFor(
                    "Boolean(document.querySelector('dialog [aria-label^=\"Удалить резервацию Строительная древесина\"]')) && !document.querySelector('.hex-footer button').disabled",
                );
                assert.ok(
                    await evaluate(
                        "[...document.querySelectorAll('dialog .kit-list p')].some(e=>e.textContent.includes('1 талант (30 кг)'))",
                    ),
                );
                await click(
                    'dialog [aria-label^="Удалить резервацию Строительная древесина"]',
                );
                await waitFor(
                    "!document.querySelector('dialog [aria-label^=\"Удалить резервацию Строительная древесина\"]') && !document.querySelector('.hex-footer button').disabled",
                );
            }
            await evaluate(
                "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Перенос').click()",
            );
            await delay(100);
            assert.equal(
                await evaluate(
                    "document.querySelector('dialog input[aria-label^=\"Количество переноса\"]').type",
                ),
                "range",
            );
            await click('[aria-label="Перенести весь доступный запас"]');
            assert.ok(
                await evaluate(
                    "(() => {const e=document.querySelector('dialog input[type=range]');return Math.abs(Number(e.value)-Number(e.max))<0.000001;})()",
                ),
            );
            await check(`${width}x${height} transfer slider`);
            if (width === 768 && height === 1024) await shot("transfer-slider");

            await click('[aria-label="Закрыть карточку"]');
            await click(
                ".hex-cell-summary .kit-action-row button:nth-child(3)",
            );
            assert.ok(
                await evaluate(
                    "![...document.querySelectorAll('dialog button')].some(e=>e.textContent.includes('Обустроить поле') || e.getAttribute('aria-label')?.startsWith('Построить:'))",
                ),
                "Land tab must not offer field construction",
            );
            assert.equal(
                await evaluate(
                    "document.querySelectorAll('dialog .soil-channel').length",
                ),
                3,
            );
            assert.equal(
                await evaluate(
                    "new Set([...document.querySelectorAll('dialog .soil-channel i')].map(e=>getComputedStyle(e).backgroundColor)).size",
                ),
                3,
            );
            await check(`${width}x${height} soil fertility`);
            if (width === 768 && height === 1024) await shot("soil-fertility");
            await click('[aria-label="Закрыть карточку"]');
        }
        await cdp("Emulation.setDeviceMetricsOverride", {
            width: 768,
            height: 1024,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await tab("Карта");
        await click(".hex-cell-summary .kit-action-row button:nth-child(2)");
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Резервы').click()",
        );
        await delay(100);
        await click('[aria-label^="Увеличить: Целевой запас"]');
        await click('[aria-label^="Увеличить: Целевой запас"]');
        await evaluate(
            "[...document.querySelectorAll('dialog button')].find(e=>e.textContent.includes('Сохранить резервацию')).click()",
        );
        await waitFor(
            "Boolean(document.querySelector('[aria-label^=\"Удалить резервацию Строительная древесина\"]')) && !document.querySelector('.hex-footer button').disabled",
        );
        await shot("reservation-slider");
        await click(
            '[aria-label^="Удалить резервацию Строительная древесина"]',
        );
        await waitFor(
            "!document.querySelector('[aria-label^=\"Удалить резервацию Строительная древесина\"]') && !document.querySelector('.hex-footer button').disabled",
        );
        await click('[aria-label="Закрыть карточку"]');
        await click(".hex-cell-summary .kit-action-row button:first-child");
        await click('[aria-label="Построить: Полуземлянка"]');
        await waitFor(
            "document.querySelector('dialog').textContent.includes('Полуземлянка №')",
        );
        await check("active construction");
        await shot("construction-768");
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Строить').click()",
        );
        await delay(50);
        await click('[aria-label="Построить: Полуземлянка"]');
        await waitFor(
            `document.querySelectorAll('dialog [aria-label^="Отменить:"]').length === 2`,
        );
        await click('[aria-label="Закрыть карточку"]');
        await tab("Работы");
        await check("populated work queue");
        await shot("jobs-768");
        await tab("Карта");
        await click(".hex-footer>.kit-button");
        await waitFor(
            "!document.querySelector('.hex-footer button').disabled && document.querySelector('.hex-footer strong').textContent.includes('5')",
        );
        await check("after weekly turn");
        await click(".hex-cell-summary .kit-action-row button:first-child");
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Объекты').click()",
        );
        await delay(50);
        await click('dialog [aria-label^="Отменить:"]');
        await waitFor(
            `document.querySelectorAll('dialog [aria-label^="Отменить:"]').length === 1`,
        );
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Запасы').click()",
        );
        await delay(100);
        await check("excavated earth inventory");
        await evaluate(
            "(() => {const e=[...document.querySelectorAll('dialog button')].find(e=>e.textContent==='Утилизировать');if(!e)throw new Error('Missing earth disposal action');e.click();})()",
        );
        await waitFor(
            "!document.querySelector('.hex-footer button').disabled && ![...document.querySelectorAll('dialog button')].some(e=>e.textContent==='Утилизировать')",
        );
        await check("earth disposal completed");
        await click('[aria-label="Закрыть карточку"]');
        await tab("Пища");
        await check("food after turn");
        await shot("food-768");
        await tab("Карта");
        await click('.world-cell[aria-label^="Луг"]');
        const readFreeArea = () =>
            evaluate(
                "(() => {const row=[...document.querySelectorAll('dialog .row-between')].find(row=>row.querySelector('strong')?.textContent==='Пригодная для строительства площадь');if(!row)throw new Error('Missing actual free area in cell card');return Number(row.querySelector('span').textContent.replace(/[^0-9,.-]/g,'').replace(',','.'));})()",
            );
        await click(".hex-cell-summary .kit-action-row button:nth-child(3)");
        const freeBeforeField = await readFreeArea();
        await click('[aria-label="Закрыть карточку"]');
        await click(".hex-cell-summary .kit-action-row button:first-child");
        await click('[aria-label="Построить: Поле · 1 акр"]');
        await waitFor(
            "Boolean(document.querySelector('dialog [aria-label^=\"Отменить: Поле\"]')) && !document.querySelector('.hex-footer button').disabled",
        );
        await check("field preparation");
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Участок').click()",
        );
        await delay(100);
        assert.ok(
            Math.abs(
                (await readFreeArea()) -
                    (freeBeforeField - FIELD_MODULE_SQUARE_METERS),
            ) < 0.11,
            "Ordering a field immediately reduces the actual free area displayed in the cell",
        );
        await check("field footprint immediately reserved");
        await shot("field-reserved-1");
        await click('[aria-label="Закрыть карточку"]');
        await click(".hex-footer>.kit-button");
        await waitFor(
            "!document.querySelector('.hex-footer button').disabled && document.querySelector('.hex-footer strong').textContent.includes('6')",
        );
        await tab("Поля");
        await check("cultivated field");
        await shot("field-768");
        await evaluate(
            "[...document.querySelectorAll('.hex-content button')].find(e=>e.textContent.includes('Начать посев')).click()",
        );
        await delay(150);
        await check("sowing ordered");
        await tab("Карта");
        const arableFraction = await evaluate(
            "(() => { const patch=document.querySelector('.world-field-patch'); const r=patch.getBoundingClientRect(); const cell=patch.parentElement.getBoundingClientRect(); return r.width*r.height/(cell.width*cell.height); })()",
        );
        assert.ok(
            arableFraction > 0.38 && arableFraction < 0.43,
            "Field must occupy its actual share of the cell",
        );
        await click(".hex-cell-summary .kit-action-row button:first-child");
        assert.ok(
            await evaluate(
                "(() => { const rows=[...document.querySelectorAll('.catalogue-viewport > .kit-list .building-choice')]; const field=rows.find(row=>row.querySelector('h3').textContent.includes('Поле')); const dwelling=rows.find(row=>row.querySelector('h3').textContent.includes('Полуземлянка')); return field && !field.textContent.includes('древесин') && !field.textContent.includes('бруса') && field.textContent.includes('2,5 трудодней') && dwelling && dwelling.textContent.includes('Строительная древесина:'); })()",
            ),
            "Catalogue shows only the blueprint's required materials",
        );
        assert.ok(
            await evaluate(
                "document.querySelector('.catalogue-viewport > .kit-list .resource-icon')?.getAttribute('src').startsWith('/resource-icons/')",
            ),
            "Construction materials use the supplied resource packs",
        );
        await check("field blueprint in common construction catalogue");
        await click('[aria-label="Смета: Поле · 1 акр"]');
        assert.ok(
            await evaluate(
                "!document.querySelector('dialog').textContent.includes('12 т')",
            ),
        );
        assert.ok(
            await evaluate(
                "!document.querySelector('dialog').textContent.includes('древесин') && !document.querySelector('dialog').textContent.includes('бруса')",
            ),
            "Field estimate contains no unused timber or logging cost",
        );
        await check("one acre field estimate");
        await shot("field-blueprint");
        await evaluate(
            "[...document.querySelectorAll('dialog button')].find(e=>e.textContent==='Начать строительство').click()",
        );
        await waitFor(
            "document.querySelector('dialog').textContent.includes('Поле · 1 акр №') && !document.querySelector('.hex-footer button').disabled",
        );
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Участок').click()",
        );
        await delay(100);
        assert.ok(
            Math.abs(
                (await readFreeArea()) -
                    (freeBeforeField - 2 * FIELD_MODULE_SQUARE_METERS),
            ) < 0.11,
            "Both completed and queued fields occupy actual cell area",
        );
        await check("second field footprint immediately reserved");
        await shot("field-reserved-2");
        await click('[aria-label="Закрыть карточку"]');
        await click(".hex-footer>.kit-button");
        await waitFor(
            "!document.querySelector('.hex-footer button').disabled && document.querySelector('.hex-footer strong').textContent.includes('7')",
        );
        await click(".hex-cell-summary .kit-action-row button:first-child");
        assert.ok(
            await evaluate(
                "document.querySelector('[aria-label=\"Построить: Поле · 1 акр\"]').disabled",
            ),
        );
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Объекты').click()",
        );
        await delay(100);
        assert.equal(
            await evaluate(
                "document.querySelectorAll('dialog [aria-label^=\"Упразднить:\"]').length",
            ),
            2,
        );
        await check("two acre modules as completed buildings");
        await shot("field-modules");
        await click('[aria-label="Закрыть карточку"]');
        await cdp("Emulation.setDeviceMetricsOverride", {
            width: 600,
            height: 800,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await tab("Поля");
        await check("populated field cohorts at 600x800");
        await shot("field-cohorts-600");
        await cdp("Emulation.setDeviceMetricsOverride", {
            width: 768,
            height: 1024,
            deviceScaleFactor: 1,
            mobile: false,
        });
        await tab("Карта");
        await click('[aria-label="Объекты выбранной клетки"]');
        await click('dialog [aria-label^="Упразднить:"]');
        await waitFor(
            "document.querySelectorAll('dialog [aria-label^=\"Упразднить:\"]').length===1 && !document.querySelector('.hex-footer button').disabled",
        );
        await check("independent field module removal");
        await evaluate(
            "[...document.querySelectorAll('dialog [role=tab]')].find(e=>e.textContent==='Строить').click()",
        );
        await delay(100);
        await click('[aria-label="Построить: Полуземлянка"]');
        await waitFor(
            "Boolean(document.querySelector('dialog [aria-label^=\"Отменить:\"]')) && !document.querySelector('.hex-footer button').disabled",
        );
        await check("building shares cell with a field module");
        await click('dialog [aria-label^="Отменить:"]');
        await waitFor(
            "!document.querySelector('dialog [aria-label^=\"Отменить:\"]') && !document.querySelector('.hex-footer button').disabled",
        );
        assert.equal(
            await evaluate(
                "document.querySelectorAll('dialog [aria-label^=\"Упразднить:\"]').length",
            ),
            1,
        );
        await click('[aria-label="Закрыть карточку"]');
        await click('.world-cell[aria-label^="Лес"]');
        await click(".hex-cell-summary .kit-action-row button:first-child");
        await check("forest build choices");
        await click('[aria-label="Закрыть карточку"]');
        await tab("Справка");
        for (let page = 0; page < 12; page++) {
            await check("help page " + page);
            const more = await evaluate(
                "!document.querySelector('[aria-label=\"Следующая страница\"]').disabled",
            );
            if (!more) break;
            await click('[aria-label="Следующая страница"]');
        }
        await tab("Пища");
        assert.equal(
            await evaluate(
                "Boolean(document.querySelector('[aria-label=\"Житель для питания\"]'))",
            ),
            false,
        );
        assert.equal(
            await evaluate(
                "[...document.querySelectorAll('[role=tab]')].some(e=>e.textContent==='Рацион')",
            ),
            false,
        );
        await tab("Жители");
        await evaluate(
            "[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='Семьи').click()",
        );
        await click(".family-heading");
        await click(".family-member");
        assert.equal(
            await evaluate(
                "document.querySelectorAll('dialog[open] [role=tab]').length",
            ),
            0,
        );
        assert.equal(
            await evaluate(
                "document.querySelectorAll('dialog[open] .nutrition-summary-row').length",
            ),
            5,
        );
        await waitFor(
            "Boolean(document.querySelector('dialog[open] [aria-label=\"Режим зернового рациона\"]'))",
        );
        await evaluate(
            "(() => { const e=document.querySelector('[aria-label=\"Режим зернового рациона\"]'); e.value='manual'; e.dispatchEvent(new Event('change',{bubbles:true})); })()",
        );
        await waitFor(
            "Boolean(document.querySelector('[aria-label^=\"Суточная выдача: Ячмень\"]'))",
        );
        await evaluate(
            "(() => { const e=document.querySelector('[aria-label^=\"Суточная выдача: Ячмень\"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'0'); e.dispatchEvent(new Event('input',{bubbles:true})); })()",
        );
        await delay(100);
        await click('[aria-label="Сохранить рацион: Ячмень"]');
        await waitFor(
            "document.querySelector('[aria-label=\"Сохранить рацион: Ячмень\"]').disabled && !document.querySelector('.hex-footer button').disabled",
        );
        await check("manual ration saved in resident card");
        await click('[aria-label="Закрыть карточку"]');
        await tab("Журнал");
        await check("journal events");
        await evaluate(
            "[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='Питание').click()",
        );
        await delay(100);
        await check("journal nutrition");
        await evaluate(
            "[...document.querySelectorAll('[role=tab]')].find(e=>e.textContent==='Расходы').click()",
        );
        await delay(100);
        await check("journal expenses");
    }
    await verifyLargeCatalogue({
        cdp,
        evaluate,
        waitFor,
        click,
        check,
        shot,
        baseUrl: process.env.HEX_UI_BASE_URL ?? "http://127.0.0.1:3007/",
    });
    assert.deepEqual(runtimeErrors, [], "Browser runtime errors");
    await writeFile(
        path.join(output, "findings.json"),
        JSON.stringify({ findings, runtimeErrors }, null, 2),
    );
    console.log(
        JSON.stringify(
            { findings, runtimeErrors, screenshots: output },
            null,
            2,
        ),
    );
    if (findings.length) process.exitCode = 1;
} finally {
    socket?.close();
    browser.kill();
}
