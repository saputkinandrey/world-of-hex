const illustrations: Readonly<Record<string, string>> = {
    "wooden-house": "/buildings/european/building3.png",
    "semi-dugout": "/buildings/rustic/semi-dugout.png",
    "wooden-granary": "/buildings/rustic/wooden-granary.png",
    caravan: "/buildings/rustic/caravan.png",
    "field-acre": "/buildings/rustic/field-acre.png",
};

export function buildingArtPath(artId: string | undefined): string | undefined {
    return artId ? illustrations[artId] : undefined;
}

interface BuildingArtProps {
    artId: string | undefined;
}
export function BuildingArt({ artId }: BuildingArtProps) {
    const path = buildingArtPath(artId);
    return path ? (
        <img
            className="building-art"
            src={path}
            alt=""
            aria-hidden="true"
            draggable={false}
        />
    ) : null;
}
