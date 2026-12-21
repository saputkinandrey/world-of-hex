import type { ExpeditionManifest } from "./expedition";
import type { ResidentProfession } from "./resident-professions";
import type {
    ManufacturedObject,
    PopulationGroup,
    RationAllocation,
    Stock,
    GrainCrop,
    CropSeason,
    FieldDefinition,
} from "@wohex/domain-data/economy";

export type Terrain =
    | "forest"
    | "field"
    | "meadow"
    | "river"
    | "hills"
    | "settlement";

export interface SoilFertility {
    red: number;
    green: number;
    blue: number;
}
export interface ForestQuality {
    constructionSuitableShare: number;
    timberRecoveryShare: number;
}
export interface CellQuality {
    forest: ForestQuality;
    soil: SoilFertility;
}
export interface RiverFlow {
    inflowKgPerWeek: number;
    outflowKgPerWeek: number;
}
export interface MapTile {
    quality: CellQuality;
    riverFlow?: RiverFlow;
    id: string;
    x: number;
    y: number;
    terrain: Terrain;
    fieldId?: string;
}

export interface HouseholdPortrait {
    wealth: string;
    contribution: number;
    summary: string;
    history: string;
}

export interface Household {
    portrait?: HouseholdPortrait;
    id: string;
    name: string;
    members: Record<string, number>;
}

export interface Resident {
    age?: number;
    relationship?: string;
    occupation?: string;
    attributes: import("@wohex/domain-data/rps/characters").AttributeSet;
    id: string;
    householdId: string;
    name: string;
    gender: "male" | "female";
    ageBandId: string;
    profession: ResidentProfession | null;
}

export interface SiteSeason {
    firstWeek: number;
    lastWeek: number;
}

export interface SiteFoodStorage {
    capacityKg: number;
    monthlyLossRate: number;
}

export interface SiteCapabilities {
    housingCapacity?: number;
    housingSeason?: SiteSeason;
    foodStorage?: SiteFoodStorage;
    cultivatedAreaHectares?: number;
}

export interface SiteDefinition {
    kind: string;
    artId?: string;
    capabilities: SiteCapabilities;
}

export interface SettlementSite extends SiteDefinition {
    areaSquareMeters: number;
    id: string;
    name: string;
    tileId: string;
    blueprintId?: string;
    object?: ManufacturedObject;
    reserveYears?: number;
}

export interface FarmsteadScenario {
    expedition?: ExpeditionManifest;
    id: string;
    version: string;
    name: string;
    settlementTileId: string;
    biomeId: string;
    mapWidth: number;
    mapHeight: number;
    tileSideMeters: number;
    crop: GrainCrop;
    cropSeason: CropSeason;
    fields: FieldDefinition[];
    grainPlanning: { surplusMultiplier: number; areaStepHectares: number };
    tiles: MapTile[];
    population: PopulationGroup[];
    households: Household[];
    residents: readonly Resident[];
    sites: SettlementSite[];
    initialStock: Stock;
    initialRation: RationAllocation[];
    initialElapsedDays?: number;
}
