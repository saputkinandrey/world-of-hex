import { generateHumanAttributes } from "@wohex/domain-data/rps/characters";
import type { Household, Resident } from "./scenario-types";
import { startingProfessions } from "./resident-professions";

// Prototype personal names; independent of the demographic and map RNG streams.
const names = {
    male: [
        "Алексий",
        "Никандр",
        "Дамон",
        "Филон",
        "Леон",
        "Мирон",
        "Тимон",
        "Дорий",
        "Клеон",
        "Феон",
        "Кир",
        "Лисандр",
        "Аристон",
        "Гектор",
        "Менандр",
        "Павсаний",
        "Симон",
        "Диодор",
        "Эвандер",
        "Каллий",
        "Мелан",
        "Нестор",
        "Орест",
        "Платон",
        "Солон",
        "Терен",
        "Федон",
        "Харитон",
        "Эрик",
        "Ясон",
    ],
    female: [
        "Агата",
        "Дафна",
        "Ирина",
        "Клея",
        "Лидия",
        "Мелисса",
        "Ника",
        "Талия",
        "Феба",
        "Хлоя",
        "Эвридика",
        "Ариадна",
        "Гелена",
        "Дора",
        "Калиста",
        "Лея",
        "Майя",
        "Нерея",
        "Олимпия",
        "Рея",
        "Селена",
        "Тея",
        "Филия",
        "Харита",
        "Элла",
        "Юлия",
        "Зоя",
        "Иона",
        "Кора",
        "Лина",
    ],
} as const;

export function createResidents(
    households: readonly Household[],
    seed: number,
): Resident[] {
    let attributeSeed = (seed ^ 0x43484152) >>> 0;
    const attributeRandom = () => {
        attributeSeed = (Math.imul(attributeSeed, 1664525) + 1013904223) >>> 0;
        return attributeSeed / 4294967296;
    };
    let value = seed >>> 0;
    const random = () => {
        value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
        return value / 4294967296;
    };
    const used = {
        male: Math.floor(random() * names.male.length),
        female: Math.floor(random() * names.female.length),
    };
    return households.flatMap((family) =>
        Object.entries(family.members).flatMap(([ageBandId, count]) =>
            Array.from({ length: count }, (_, index) => {
                const gender = random() < 0.5 ? "male" : "female";
                return {
                    id: `${family.id}:${ageBandId}:${index + 1}`,
                    householdId: family.id,
                    attributes: generateHumanAttributes(attributeRandom),
                    name: names[gender][used[gender]++ % names[gender].length],
                    gender,
                    ageBandId,
                    profession:
                        ageBandId === "adults" || ageBandId === "senior"
                            ? startingProfessions[
                                  Math.floor(
                                      random() * startingProfessions.length,
                                  )
                              ]
                            : ageBandId === "teenagers"
                              ? "apprentice"
                              : null,
                };
            }),
        ),
    );
}
