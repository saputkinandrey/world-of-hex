import type { ReactNode } from "react";
import {
    EARTH_ID,
    OFFCUTS_ID,
    PLANK_ID,
    STRAW_ID,
    TIMBER_ID,
} from "../src/materials";
import { NATURAL_TIMBER_ID } from "../src/forest-resources";
import {
    SOWN_SEED_ID,
    STANDING_GRAIN_ID,
    STANDING_STRAW_ID,
} from "../src/resource-ids";

// Asset bindings only: resources without a matching illustration keep their text.
const resourceIcons: Readonly<Record<string, string>> = {
    "research-barley": "/resource-icons/crafting/sack_of_grain.png",
    "food-apples": "/resource-icons/foods-potions/Food_0.png",
    "resource-water": "/resource-icons/foods-potions/Potion_16.png",
    [SOWN_SEED_ID]: "/resource-icons/pack-01/icons/res_007.png",
    [STANDING_GRAIN_ID]: "/resource-icons/pack-01/icons/res_007.png",
    [STRAW_ID]: "/resource-icons/pack-01/icons/res_007.png",
    [STANDING_STRAW_ID]: "/resource-icons/pack-01/icons/res_007.png",
    [TIMBER_ID]: "/resource-icons/crafting/wood_log.png",
    [NATURAL_TIMBER_ID]: "/resource-icons/pack-01/icons/res_006.png",
    [PLANK_ID]: "/resource-icons/crafting/oak_plank.png",
    [OFFCUTS_ID]: "/resource-icons/pack-01/icons/res_006.png",
    [EARTH_ID]: "/resource-icons/pack-01/icons/res_005.png",
};

interface ResourceLabelProps {
    id: string;
    children: ReactNode;
}

export function ResourceLabel({ id, children }: ResourceLabelProps) {
    const icon = resourceIcons[id];
    if (!icon) return <>{children}</>;
    return (
        <span className="resource-label">
            <img
                className="resource-icon"
                src={icon}
                width={32}
                height={32}
                alt=""
                aria-hidden="true"
            />
            <span className="resource-label-text">{children}</span>
        </span>
    );
}
