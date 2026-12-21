import { readFile } from "node:fs/promises";
import path from "node:path";
import type { HelpArticle } from "../components/help-content";

const catalogue = [
    { id: "start", title: "Первые шаги", file: "content/help/start.md" },
    {
        id: "units",
        title: "Торговые меры и веса · 1.0.0",
        file: "../project-sources/world_of_hex_trade_units_v1.0.0.md",
    },
    {
        id: "calendar",
        title: "Календарь и сезоны",
        file: "content/help/calendar.md",
    },
    { id: "work", title: "Работы и приоритеты", file: "content/help/work.md" },
    {
        id: "storage",
        title: "Запасы, резервации и доставка",
        file: "content/help/storage.md",
    },
    {
        id: "buildings",
        title: "Строительство и земля",
        file: "content/help/buildings.md",
    },
    {
        id: "population",
        title: "Жители и ограничения модели",
        file: "content/help/population.md",
    },
    {
        id: "scenario",
        title: "Архив допущений сценария",
        file: "content/help/scenario.md",
    },
];
export async function loadHelpArticles(): Promise<HelpArticle[]> {
    return Promise.all(
        catalogue.map(async ({ file, ...article }) => ({
            ...article,
            markdown: await readFile(path.resolve(process.cwd(), file), "utf8"),
        })),
    );
}
