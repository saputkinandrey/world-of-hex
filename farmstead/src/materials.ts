export const TIMBER_ID = "timber-8-inch";
export const EARTH_ID = "excavated-earth";
export const PLANK_ID = "plank-2-inch";
export const STRAW_ID = "barley-straw";
export const OFFCUTS_ID = "wood-offcuts";
export const CLOTH_ID = "prepared-cloth";
export const SACK_ID = "bulk-sack";
export const SACK_TARE_KG = 0.5;
const PENDING_OUTPUT_PREFIX = "pending-material:";
export interface PendingOutputReference {
    resourceId: string;
    ownerId?: string;
}
export function pendingMaterialId(id: string, ownerId?: string): string {
    if (ownerId !== undefined && !ownerId)
        throw new Error("Pending output requires a non-empty owner ID.");
    return (
        PENDING_OUTPUT_PREFIX +
        (ownerId === undefined ? id : JSON.stringify([id, ownerId]))
    );
}
export function pendingOutputReference(
    id: string,
): PendingOutputReference | undefined {
    if (!id.startsWith(PENDING_OUTPUT_PREFIX)) return undefined;
    const value = id.slice(PENDING_OUTPUT_PREFIX.length);
    if (!value.startsWith("[")) return { resourceId: value };
    const parts: unknown = JSON.parse(value);
    if (
        !Array.isArray(parts) ||
        parts.length !== 2 ||
        parts.some((part) => typeof part !== "string" || !part)
    )
        throw new Error("Invalid owned pending output ID: " + id);
    return { resourceId: parts[0], ownerId: parts[1] };
}
export const CUBIC_METERS_PER_CUBIC_FOOT = 0.3048 ** 3;
// LTC3 p. 36: piled earth, 80 lb/ft3. Selected bulk-earth density for this preset.
export const EARTH_KG_PER_CUBIC_METER = 1300; // Rounded from the LTC3 80 lb/ft3 reference.
interface ConstructionGood {
    id: string;
    name: string;
    massKgPerUnit: number;
    unit: "kg" | "m3" | "item";
}
export const constructionGoods = [
    { id: SACK_ID, name: "Мешок для сыпучих товаров", massKgPerUnit: SACK_TARE_KG, unit: "item" },
    { id: CLOTH_ID, name: "Ткань для пошива", massKgPerUnit: 1, unit: "kg" },
    {
        id: STRAW_ID,
        name: "Солома ячменя (сухая)",
        massKgPerUnit: 1,
        unit: "kg",
    },
    {
        id: TIMBER_ID,
        name: "Строительная древесина",
        massKgPerUnit: 1,
        unit: "kg",
    },
    {
        id: EARTH_ID,
        name: "Вынутый грунт",
        massKgPerUnit: EARTH_KG_PER_CUBIC_METER,
        unit: "m3",
    },
    { id: PLANK_ID, name: "Доска 2 дюйма", massKgPerUnit: 1, unit: "kg" },
    { id: OFFCUTS_ID, name: "Древесные обрезки", massKgPerUnit: 1, unit: "kg" },
] as const satisfies readonly ConstructionGood[];
export type MaterialId = (typeof constructionGoods)[number]["id"];
export type MaterialStock = Readonly<Partial<Record<MaterialId, number>>>;
export function constructionGood(id: string): ConstructionGood | undefined {
    return constructionGoods.find((good) => good.id === id);
}
// LTC3 p. 22, prepared 8-inch posts, at the reference skill.
export const TIMBER_KG_PER_PERSON_DAY = 20; // Rounded prototype norm from 43 lb/day.
export function timberKg(stock: MaterialStock): number {
    const quantity = stock[TIMBER_ID] ?? 0;
    if (!Number.isFinite(quantity) || quantity < 0)
        throw new Error("Timber stock must be finite and non-negative.");
    return quantity;
}
