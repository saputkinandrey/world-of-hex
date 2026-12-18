import { SQUARE_METERS_PER_HECTARE } from "@wohex/domain-data/economy";
import { HECTARES_PER_ACRE } from "../src/land-units";
import type { SiteCapabilities } from "../src/scenario-types";
import { format } from "./format";

export function sitePurpose(capabilities: SiteCapabilities): string {
    const parts: string[] = [];
    if (capabilities.housingCapacity !== undefined)
        parts.push(`${capabilities.housingCapacity} мест`);
    if (capabilities.foodStorage)
        parts.push(
            `${format(capabilities.foodStorage.capacityKg / 1000)} т хранения`,
        );
    if (capabilities.cultivatedAreaHectares !== undefined)
        parts.push(
            `${format(capabilities.cultivatedAreaHectares / HECTARES_PER_ACRE)} акр пашни`,
        );
    return parts.length ? parts.join(" · ") : "Объект";
}

export function siteArea(
    capabilities: SiteCapabilities,
    areaSquareMeters: number,
): string {
    return capabilities.cultivatedAreaHectares !== undefined
        ? `${format(areaSquareMeters / (HECTARES_PER_ACRE * SQUARE_METERS_PER_HECTARE))} акр`
        : `${format(areaSquareMeters)} м²`;
}
