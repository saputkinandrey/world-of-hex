// Starting specializations are descriptive; the common work queue is unchanged.
export const residentProfessions = {
    farmer: "Земледелец",
    lumberjack: "Лесоруб",
    builder: "Строитель",
    gatherer: "Собиратель",
    miner: "Рудокоп",
    hunter: "Охотник",
    blacksmith: "Кузнец",
    apprentice: "Ученик",
} as const;
export type ResidentProfession = keyof typeof residentProfessions;
export const startingProfessions: readonly ResidentProfession[] = [
    "farmer",
    "lumberjack",
    "builder",
    "gatherer",
    "miner",
    "hunter",
    "blacksmith",
];
