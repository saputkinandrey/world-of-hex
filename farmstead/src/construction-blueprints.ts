import { areaFoodStorage } from "./site-storage";
import { HECTARES_PER_ACRE } from "./land-units";
import { physicalEntity } from "./physical-entities";
import {
    KILOGRAMS_PER_POUND,
    SQUARE_METERS_PER_HECTARE,
    granaryDefinition,
    materialMass,
    manufacturedMass,
    type FlowEntityDefinition,
    type FlowEntry,
    type ManufacturedObjectDefinition,
    type MaterialGeometry,
    type ProcessDefinition,
    type ProjectDefinition,
    type ProjectNodeDefinition,
} from "@wohex/domain-data/economy";
import {
    TIMBER_ID,
    EARTH_ID,
    PLANK_ID,
    OFFCUTS_ID,
    EARTH_KG_PER_CUBIC_METER,
    CUBIC_METERS_PER_CUBIC_FOOT,
} from "./materials";
import type { SiteDefinition } from "./scenario-types";
import { fieldDevelopment } from "./field-development-profile";
import { MINIMUM_PROGRESS_PERSON_DAYS } from "./work-profile";
import {
    PREPARED_FIELD_SPACE_ID,
    FIELD_SPACE_ID,
    OCCUPIED_SPACE_ID,
} from "./physical-entities";

const preparedFieldSpace: FlowEntityDefinition = {
    id: PREPARED_FIELD_SPACE_ID,
    name: "Подготовленная площадь поля",
    kind: "resource",
    locationScope: "project",
    unitMassKg: null,
    unitLabel: "м²",
};

export type BlueprintId =
    | "wooden-house"
    | "wooden-granary"
    | "semi-dugout"
    | "field-acre";
export interface BuildingBlueprint {
    id: BlueprintId;
    name: string;
    areaSquareMeters: number;
    heightMeters: number;
    result: SiteDefinition;

    spaceResourceId: string;
    project: ProjectDefinition;
    notes: readonly string[];
}
const MATERIAL_MASS_STEP_KG = 10;
const EARTH_VOLUME_STEP_M3 = 0.1;
const LABOUR_STEP_PERSON_DAYS = 0.5;
function roundToStep(value: number, step: number): number {
    return Math.round(value / step) * step;
}
function roundedWoodGeometry(geometry: MaterialGeometry): MaterialGeometry {
    const mass = roundToStep(materialMass(geometry), MATERIAL_MASS_STEP_KG);
    return {
        ...geometry,
        pf:
            mass /
            geometry.material.densityKgPerCubicMeter /
            geometry.referenceVolumeCubicMeters,
    };
}
const WOOD_DENSITY = 500;
const wood = {
    id: "wood",
    name: "Древесина",
    densityKgPerCubicMeter: WOOD_DENSITY,
};
const earth = {
    id: "earth",
    name: "Грунт",
    densityKgPerCubicMeter: EARTH_KG_PER_CUBIC_METER,
};
const WOOD_WEIGHT_PER_UNIT_LB = 2.67;
const WOOD_8_INCH_COST_PER_UNIT = 1.26;
const WOOD_2_INCH_COST_PER_UNIT = 4.14;
const EARTH_COST_PER_UNIT = 0.85;
const EARTH_WEIGHT_PER_UNIT_LB = 3.75;
const WOOD_ASSEMBLY_SHARE = 0.2;
const EARTH_ASSEMBLY_SHARE = 0.1;
const SOURCE_WORK_DAYS_PER_MONTH = 25;
const MIXED_CREW_PAY_FACTOR = 0.55;
const CARPENTER_DAY_RATE =
    (790 * MIXED_CREW_PAY_FACTOR) / SOURCE_WORK_DAYS_PER_MONTH;
const MASON_DAY_RATE =
    (900 * MIXED_CREW_PAY_FACTOR) / SOURCE_WORK_DAYS_PER_MONTH;
const EXCAVATOR_ST = 10;
const EXCAVATOR_BASIC_LIFT_LB = EXCAVATOR_ST ** 2 / 5;
const SOIL_CUBIC_METERS_PER_PERSON_DAY =
    EXCAVATOR_BASIC_LIFT_LB * 10 * CUBIC_METERS_PER_CUBIC_FOOT;
const PLANK_KG_PER_PERSON_DAY = 12 * KILOGRAMS_PER_POUND;

const timber = physicalEntity(TIMBER_ID);
const soil = physicalEntity(EARTH_ID);
const plank = physicalEntity(PLANK_ID);
const offcuts = physicalEntity(OFFCUTS_ID);
function part(
    id: string,
    name: string,
    composition: readonly MaterialGeometry[],
): ManufacturedObjectDefinition {
    return { id, name, composition, components: [] };
}
function flow(entity: FlowEntityDefinition, quantity: number): FlowEntry {
    return { entity, quantity };
}
function process(
    id: string,
    name: string,
    requiredPersonDays: number,
    inputs: readonly FlowEntry[],
    outputs: readonly FlowEntry[],
    dependencies: readonly string[],
    massBalance?: ProcessDefinition["massBalance"],
): ProjectNodeDefinition {
    const definition: ProcessDefinition = {
        minimumProgressPersonDays: MINIMUM_PROGRESS_PERSON_DAYS,
        id,
        name,
        requiredPersonDays: Math.max(
            LABOUR_STEP_PERSON_DAYS,
            roundToStep(requiredPersonDays, LABOUR_STEP_PERSON_DAYS),
        ),
        inputs,
        outputs,
        means: [],
        referenceSkill: 12,
        executionMode: "active",
        massBalance,
    };
    return { process: definition, dependencies };
}
function install(
    id: string,
    name: string,
    object: ManufacturedObjectDefinition,
    inputs: readonly FlowEntry[],
    personDays: number,
    dependencies: readonly string[],
): ProjectNodeDefinition {
    return process(
        id,
        name,
        personDays,
        inputs,
        [
            flow(
                {
                    id: object.id,
                    name: object.name,
                    kind: "resource",
                    locationScope: "project",
                    unitMassKg: manufacturedMass(object),
                },
                1,
            ),
        ],
        dependencies,
    );
}
function woodAssembly(
    massKg: number,
    costPerUnit = WOOD_8_INCH_COST_PER_UNIT,
): number {
    return (
        ((massKg / KILOGRAMS_PER_POUND / WOOD_WEIGHT_PER_UNIT_LB) *
            costPerUnit *
            WOOD_ASSEMBLY_SHARE) /
        CARPENTER_DAY_RATE
    );
}
function earthAssembly(volume: number): number {
    return (
        (((volume * EARTH_KG_PER_CUBIC_METER) /
            KILOGRAMS_PER_POUND /
            EARTH_WEIGHT_PER_UNIT_LB) *
            EARTH_COST_PER_UNIT *
            EARTH_ASSEMBLY_SHARE) /
        MASON_DAY_RATE
    );
}
function composite(
    id: string,
    name: string,
    parts: readonly ManufacturedObjectDefinition[],
): ManufacturedObjectDefinition {
    return {
        id,
        name,
        composition: [],
        components: parts.map((child) => ({
            role: child.id,
            quantity: 1,
            criticality: 1,
            child,
        })),
    };
}
function legacyBuilding(
    id: "wooden-house" | "wooden-granary",
    name: string,
    area: number,
    result: SiteDefinition,
): BuildingBlueprint {
    const height = 2.5;
    const referenceVolume = area * height;
    const materialUnits =
        (referenceVolume / CUBIC_METERS_PER_CUBIC_FOOT) * 8 * 0.25;
    const mass = roundToStep(
        materialUnits * WOOD_WEIGHT_PER_UNIT_LB * KILOGRAMS_PER_POUND,
        MATERIAL_MASS_STEP_KG,
    );
    const shell = part(`${id}-shell`, "Деревянная оболочка", [
        {
            material: wood,
            referenceVolumeCubicMeters: referenceVolume,
            pf: mass / WOOD_DENSITY / referenceVolume,
        },
    ]);
    return {
        id,
        name,
        areaSquareMeters: area,
        heightMeters: height,
        result,

        spaceResourceId: OCCUPIED_SPACE_ID,
        project: {
            id,
            name,
            object: composite(id, name, [shell]),
            nodes: [
                install(
                    "assemble-shell",
                    "Сборка оболочки",
                    shell,
                    [flow(timber, mass)],
                    woodAssembly(mass),
                    [],
                ),
            ],
        },
        notes: [
            "Сохранённый капитальный чертёж: стены 8 дюймов. Нормы ЛТЦ3, стр. 22–23, 34, 36–37.",
        ],
    };
}

// Specific prototype content, never defaults of the Project or geometry engine.
const length = 6;
const width = 4;
const depth = 0.9;
const roofMargin = 0.3;
const roofEarthThickness = 0.15;
const aboveGroundWallHeight = 0.6;
const earthWallThickness = 0.3;
const roofArea = (length + roofMargin * 2) * (width + roofMargin * 2);
const excavationVolume = length * width * depth;
const postFrameGeometry: MaterialGeometry = roundedWoodGeometry({
    material: wood,
    referenceVolumeCubicMeters: length * width * 1.8,
    pf: 0.01,
});
const roofFrameGeometry: MaterialGeometry = roundedWoodGeometry({
    material: wood,
    referenceVolumeCubicMeters: roofArea * 0.2032,
    pf: 0.18,
});
const wallGeometry: MaterialGeometry = {
    material: earth,
    referenceVolumeCubicMeters: roundToStep(
        ((length + 2 * earthWallThickness) * (width + 2 * earthWallThickness) -
            length * width) *
            aboveGroundWallHeight,
        EARTH_VOLUME_STEP_M3,
    ),
    pf: 1,
};
const roofGeometry: MaterialGeometry = {
    material: earth,
    referenceVolumeCubicMeters: roundToStep(
        roofArea * roofEarthThickness,
        EARTH_VOLUME_STEP_M3,
    ),
    pf: 1,
};
const doorMass = 30;
const doorBlankMass = 40; // Rounded content preset: 30 kg boards + 10 kg offcuts.
const excavation: FlowEntityDefinition = {
    id: "dugout-site",
    name: "Подготовленный участок и земляной пол",
    kind: "resource",
    locationScope: "project",
    unitMassKg: null,
};
const frame = part("dugout-frame", "Несущий каркас", [postFrameGeometry]);
const walls = part("dugout-walls", "Земляное ограждение", [wallGeometry]);
const roofFrame = part("dugout-roof-frame", "Каркас крыши", [
    roofFrameGeometry,
]);
const roofCover = part("dugout-roof-cover", "Земляное покрытие крыши", [
    roofGeometry,
]);
const door = part("dugout-door", "Входная дверь", [
    {
        material: wood,
        referenceVolumeCubicMeters: doorMass / WOOD_DENSITY,
        pf: 1,
    },
]);
const hearthGeometry: MaterialGeometry = {
    material: earth,
    referenceVolumeCubicMeters: 0.1,
    pf: 1,
};
const hearth = part("dugout-hearth", "Земляной очаг", [hearthGeometry]);
const dugoutId = "semi-dugout";
const dugoutName = "Полуземлянка";
const dugoutNodes = [
    process(
        "excavate-soil",
        "Выемка грунта",
        excavationVolume / SOIL_CUBIC_METERS_PER_PERSON_DAY,
        [],
        [flow(soil, excavationVolume), flow(excavation, 1)],
        [],
        {
            mode: "open",
            reason: "Underground soil and excavation depletion are intentionally untracked.",
        },
    ),
    install(
        "timber-frame",
        "Сборка несущего каркаса",
        frame,
        [flow(timber, materialMass(postFrameGeometry))],
        woodAssembly(materialMass(postFrameGeometry)),
        ["excavate-soil"],
    ),
    install(
        "compact-walls",
        "Устройство земляных стен",
        walls,
        [flow(soil, wallGeometry.referenceVolumeCubicMeters)],
        earthAssembly(wallGeometry.referenceVolumeCubicMeters),
        ["timber-frame"],
    ),
    install(
        "roof-frame",
        "Сборка каркаса крыши",
        roofFrame,
        [flow(timber, materialMass(roofFrameGeometry))],
        woodAssembly(materialMass(roofFrameGeometry)),
        ["timber-frame"],
    ),
    install(
        "roof-cover",
        "Устройство земляной кровли",
        roofCover,
        [flow(soil, roofGeometry.referenceVolumeCubicMeters)],
        earthAssembly(roofGeometry.referenceVolumeCubicMeters),
        ["roof-frame"],
    ),
    process(
        "shape-door",
        "Подготовка досок для двери",
        doorMass / PLANK_KG_PER_PERSON_DAY,
        [flow(timber, doorBlankMass)],
        [flow(plank, doorMass), flow(offcuts, doorBlankMass - doorMass)],
        [],
    ),
    install(
        "install-door",
        "Сборка и установка двери",
        door,
        [flow(plank, doorMass)],
        woodAssembly(doorMass, WOOD_2_INCH_COST_PER_UNIT),
        ["shape-door", "compact-walls"],
    ),
    install(
        "build-hearth",
        "Устройство земляного очага",
        hearth,
        [flow(soil, hearthGeometry.referenceVolumeCubicMeters)],
        earthAssembly(hearthGeometry.referenceVolumeCubicMeters),
        ["excavate-soil"],
    ),
];
// Existing prototype granary footprint; storage is derived from this same area.
const GRANARY_AREA_SQUARE_METERS = 14;

export const buildingBlueprints: readonly BuildingBlueprint[] = [
    {
        id: dugoutId,
        name: dugoutName,
        areaSquareMeters: length * width,
        heightMeters: 1.8,
        result: { kind: "house", capabilities: { housingCapacity: 12 } },

        spaceResourceId: OCCUPIED_SPACE_ID,
        project: {
            id: dugoutId,
            name: dugoutName,
            nodes: dugoutNodes,
            object: composite(dugoutId, dugoutName, [
                frame,
                walls,
                roofFrame,
                roofCover,
                door,
                hearth,
            ]),
        },
        notes: [
            "Нормы округлены: древесина до 10 кг, грунт до 0,1 м³, труд до 0,5 трудодня. Плотность грунта — 1300 кг/м³. Баланс массы сохраняется по округлённым определениям, кроме открытой выемки.",
            "Чертёж прототипа: 6×4 м, заглубление 0,9 м, 12 мест по 2 м² на человека. Размеры, PF и вместимость — параметры этого чертежа, а не универсальные нормы ЛТЦ3.",
            "Выемка: ЛТЦ3, стр. 20, BL×10 ft³/день; ST 10, металлический инструмент, неглубокий грунт. Каркас: PF 0,01 от объёма 24×1,8 м³; крыша: PF 0,18 от слоя толщиной 8 дюймов. PF безразмерны.",
            "Подготовленный брус: 43 lb/трудодень; доска 2 дюйма: 12 lb/трудодень (стр. 22). Сборка дерева: 20%, земляных частей: 10% цены (стр. 34, 36–37), смешанная бригада при эталонном навыке. Цена используется только для калибровки труда.",
            "Грунт из выемки поступает в клетку и расходуется на стены, кровлю и очаг. Обрезки двери остаются товаром. Выемка — открытый процесс: подземный грунт и его истощение не учитываются. Баланс остальных строительных процессов замкнут. Сушка древесины, динамические навыки, топливо, вентиляция и тепловой баланс пока не моделируются; зимнее укрытие — свойство завершённого чертежа.",
        ],
    },
    legacyBuilding("wooden-house", "Деревянный дом", 20, {
        kind: "house",
        capabilities: { housingCapacity: 10 },
    }),
    legacyBuilding(
        "wooden-granary",
        "Деревянный амбар",
        GRANARY_AREA_SQUARE_METERS,
        {
            kind: "granary",
            capabilities: {
                foodStorage: areaFoodStorage(
                    granaryDefinition,
                    GRANARY_AREA_SQUARE_METERS,
                ),
            },
        },
    ),
    {
        id: "field-acre",
        name: "Поле · 1 акр",
        areaSquareMeters:
            fieldDevelopment.areaAcres *
            HECTARES_PER_ACRE *
            SQUARE_METERS_PER_HECTARE,
        heightMeters: 0,
        result: {
            kind: "field",
            capabilities: {
                cultivatedAreaHectares:
                    fieldDevelopment.areaAcres * HECTARES_PER_ACRE,
            },
        },

        spaceResourceId: FIELD_SPACE_ID,
        project: {
            id: "field-acre",
            name: "Подготовка одного акра поля",
            object: composite("field-acre", "Подготовленное поле", []),
            nodes: [
                process(
                    "prepare-field",
                    "Подготовка поля",
                    fieldDevelopment.personDaysPerAcre *
                        fieldDevelopment.areaAcres,
                    [],
                    [
                        flow(
                            preparedFieldSpace,
                            fieldDevelopment.areaAcres *
                                HECTARES_PER_ACRE *
                                SQUARE_METERS_PER_HECTARE,
                        ),
                    ],
                    [],
                ),
            ],
        },
        notes: [
            "Модуль поля — 1 акр. Подготовка — 2,5 трудодня на акр по решению пользователя; посев выполняется отдельно. Площадь резервируется при заказе; подготовленная площадь накапливается в проекте пропорционально выполненной работе.",
        ],
    },
];
export function getBuildingBlueprint(id: BlueprintId): BuildingBlueprint {
    const blueprint = buildingBlueprints.find((entry) => entry.id === id);
    if (!blueprint) throw new Error("Unknown building blueprint: " + id);
    return blueprint;
}
