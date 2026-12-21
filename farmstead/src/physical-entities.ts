import {
    defaultEconomyConfig,
    type FlowEntityDefinition,
} from "@wohex/domain-data/economy";
import { getGoodMassKg } from "./catalog";
import {
    constructionGoods,
    pendingMaterialId,
    pendingOutputReference,
} from "./materials";
import {
    MINA_KG,
    GRAIN_QUANTUM_KG,
    TALENT_KG,
    METRETES_LITRES,
    WATER_NUTRITION_UNIT_LITRES,
} from "./trade-standards";
import { NATURAL_TIMBER_ID, forestResourceProfile } from "./forest-resources";
export * from "./resource-ids";
import {
    OCCUPIED_SPACE_ID,
    FIELD_SPACE_ID,
    RIVER_WATER_ID,
    SOWN_SEED_ID,
    STANDING_GRAIN_ID,
    STANDING_STRAW_ID,
    BUILDABLE_SPACE_ID,
    SOIL_RED_ID,
    SOIL_GREEN_ID,
    SOIL_BLUE_ID,
} from "./resource-ids";
export function stationaryEntity(
    id: string,
    name: string,
    unitMassKg: number | null = 1,
): FlowEntityDefinition {
    return { id, name, kind: "resource", locationScope: "cell", unitMassKg };
}
export interface PhysicalEntity extends FlowEntityDefinition {
    foodGoodId?: string;
    pendingOf?: string;
    outputOwnerId?: string;
}
const entities: readonly PhysicalEntity[] = [
    ...constructionGoods.map((good) => ({
        id: good.id,
        name: good.name,
        kind: "good" as const,
        locationScope: "cell" as const,
        unitMassKg: good.massKgPerUnit,
        quantityStep: MINA_KG / good.massKgPerUnit,
    })),
    ...defaultEconomyConfig.goods
        .filter((good) => {
            return defaultEconomyConfig.goodProfiles.some(
                (profile) =>
                    profile.goodType === good.goodType &&
                    (profile.weightPerUnitLbs > 0 ||
                        good.id === "resource-water"),
            );
        })
        .map((good) => ({
            id: good.id,
            name: good.name,
            kind: "good" as const,
            locationScope: "cell" as const,
            foodGoodId: good.id,
            ...(good.goodType === "Зерновые"
                ? { quantityStep: GRAIN_QUANTUM_KG / getGoodMassKg(good.id) }
                : {}),
            unitMassKg:
                good.id === "resource-water"
                    ? (WATER_NUTRITION_UNIT_LITRES * TALENT_KG) /
                      METRETES_LITRES
                    : getGoodMassKg(good.id),
        })),
    stationaryEntity(
        NATURAL_TIMBER_ID,
        "Древесина на корню",
        forestResourceProfile.timberKgPerCubicMeter,
    ),
    ...[
        [SOIL_RED_ID, "Плодородие · красный"],
        [SOIL_GREEN_ID, "Плодородие · зелёный"],
        [SOIL_BLUE_ID, "Плодородие · синий"],
    ].map(([id, name]) => ({
        ...stationaryEntity(id, name, null),
        unitLabel: "%",
    })),
    stationaryEntity(RIVER_WATER_ID, "Речная вода"),
    stationaryEntity(SOWN_SEED_ID, "Высеянные семена"),
    {
        ...stationaryEntity(STANDING_GRAIN_ID, "Зерно на поле"),
        quantityStep: GRAIN_QUANTUM_KG,
    },
    stationaryEntity(STANDING_STRAW_ID, "Солома на поле"),
    stationaryEntity(OCCUPIED_SPACE_ID, "Занятая строительная площадь", null),
    stationaryEntity(FIELD_SPACE_ID, "Площадь, занятая полями", null),
    stationaryEntity(
        BUILDABLE_SPACE_ID,
        "Пригодная для строительства площадь",
        null,
    ),
];
function pendingEntity(
    source: PhysicalEntity,
    ownerId?: string,
): PhysicalEntity {
    return {
        ...stationaryEntity(
            pendingMaterialId(source.id, ownerId),
            `Неполная порция: ${source.name}`,
            source.unitMassKg,
        ),
        pendingOf: source.id,
        foodGoodId: source.foodGoodId,
        outputOwnerId: ownerId,
    };
}
const byId = new Map(
    [
        ...entities,
        ...entities
            .filter((entity) => entity.quantityStep !== undefined)
            .map((entity) => pendingEntity(entity)),
    ].map((entity) => [entity.id, entity]),
);
function findPhysicalEntity(id: string): PhysicalEntity | undefined {
    const registered = byId.get(id);
    if (registered) return registered;
    const reference = pendingOutputReference(id);
    if (!reference || reference.ownerId === undefined) return undefined;
    const source = byId.get(reference.resourceId);
    if (!source || source.quantityStep === undefined) return undefined;
    return pendingEntity(source, reference.ownerId);
}
export function physicalEntity(id: string): PhysicalEntity {
    const entity = findPhysicalEntity(id);
    if (!entity) throw new Error("Unknown physical entity: " + id);
    return entity;
}
export const movableEntities = entities.filter(
    (entity) => entity.kind === "good",
);

// Inventory indexing also supports IDs without physical definitions. Only a
// registered resource can impose a discrete quantity step on those stores.
export function resourceQuantityStep(id: string): number | undefined {
    return findPhysicalEntity(id)?.quantityStep;
}
