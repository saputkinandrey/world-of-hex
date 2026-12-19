import { defaultEconomyConfig } from "@wohex/domain-data/economy";
import { EARTH_ID, EARTH_KG_PER_CUBIC_METER, SACK_ID, SACK_TARE_KG } from "./materials";
import { physicalEntity } from "./physical-entities";
import { TALENT_KG, MEDIMNOS_LITRES } from "./trade-standards";
import { tradeFamily } from "./trade-units";
import type { ContainerDefinition } from "./stock-lots";

export interface PackingProfile {
    goodId: string;
    bulk: boolean;
    litresPerUnit: number | null;
    source: string;
}
const dryLegumes = new Set([
    "food-peas",
    "research-chickpeas",
    "research-lentils",
    "research-black-beans",
    "research-kidney-beans",
    "research-pinto-beans",
    "research-navy-beans",
    "research-soybeans",
    "research-lima-beans",
    "research-fava-beans",
    "research-mung-beans",
    "research-adzuki-beans",
    "research-black-eyed-peas",
    "research-cannellini-beans",
    "research-cranberry-beans",
    "research-chickpea-flour",
    "food-salt",
]);
export const packingProfiles: readonly PackingProfile[] = [
    ...defaultEconomyConfig.goods
        .filter((good) => tradeFamily(good.id) === "dry")
        .map((good) => ({
            goodId: good.id,
            bulk: true,
            litresPerUnit:
                (physicalEntity(good.id).unitMassKg! * MEDIMNOS_LITRES) /
                TALENT_KG,
            source: "trade-standards.ts: TALENT_KG / MEDIMNOS_LITRES; existing grain trade measure",
        })),
    {
        goodId: EARTH_ID,
        bulk: true,
        litresPerUnit: 1000,
        source:
            "materials.ts: excavated earth unit m3; 1000 L/m3, density " +
            EARTH_KG_PER_CUBIC_METER +
            " kg/m3",
    },
    ...defaultEconomyConfig.goods
        .filter(
            (good) =>
                tradeFamily(good.id) !== "dry" &&
                (dryLegumes.has(good.id) || good.goodType === "Орехи/семена"),
        )
        .map((good) => ({
            goodId: good.id,
            bulk: true,
            litresPerUnit: null,
            source: "DEC-CAR-006: bulk volume not established",
        })),
];
export function packingVolumeLitres(goodId: string, quantity: number): number {
    const profile = packingProfiles.find((entry) => entry.goodId === goodId);
    if (!profile?.bulk)
        throw new Error("Товар не определён как сыпучий: " + goodId);
    if (profile.litresPerUnit === null)
        throw new Error("DEC-CAR-006: не задан объём товара " + goodId);
    return quantity * profile.litresPerUnit;
}
// Explicit prototype dimensions proposed to the operator; never physical norms
// inferred from the sack's commercial cargo designation.
export const sackDefinition: ContainerDefinition = {
    id: SACK_ID,
    name: "Мешок для сыпучих товаров",
    tareMassKg: SACK_TARE_KG,
    payloadKg: 80,
    capacityLitres: 80,
    externalVolumeLitres: 80,
    compatibleGoods: packingProfiles
        .filter((profile) => profile.bulk)
        .map((profile) => profile.goodId),
};
// Economics stay outside the physical object definition.
// LTC3 pp.22-23: prepared cloth $1.15/lb, routine labour factor .55,
// 25 workdays/month. LTC3 p.48: tailor $750/month. GOODS!D17 / LT p.34: $13 sack.
export const sackEconomics = {
    priceGurpsDollars: 13,
    clothDollarsPerPound: 1.15,
    tailorMonthlyDollars: 750,
    routineLabourFactor: 0.55,
    workdaysPerMonth: 25,
};
