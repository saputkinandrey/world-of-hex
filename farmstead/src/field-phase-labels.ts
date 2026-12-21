import type { FieldPhase } from "@wohex/domain-data/economy";

export const phaseNames: Record<FieldPhase, string> = {
    idle: "Поле не засеяно",
    sowing: "Посев",
    growing: "Рост ячменя",
    ready: "Урожай созрел",
    harvesting: "Сбор урожая",
    "storage-blocked": "Урожай ожидает место в амбаре",
    harvested: "Урожай собран",
    failed: "Посев погиб: закончился сезон роста",
};
