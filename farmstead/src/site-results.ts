import { manufacturedObject } from "@wohex/domain-data/economy";
import type { BuildingBlueprint } from "./construction-blueprints";
import type { ConstructionProject } from "./construction";
import type { SettlementSite } from "./scenario-types";

export function materializeSite(
    project: ConstructionProject,
    blueprint: BuildingBlueprint,
): SettlementSite {
    return {
        ...blueprint.result,
        artId: blueprint.result.artId ?? blueprint.id,
        capabilities: { ...blueprint.result.capabilities },
        id: project.id,
        name: project.name,
        tileId: project.tileId,
        blueprintId: blueprint.id,
        areaSquareMeters: blueprint.areaSquareMeters,
        object: manufacturedObject(blueprint.project.object),
    };
}
