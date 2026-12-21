import type { Resident } from "../src/scenario-types";
import type { ResidentProfession } from "../src/resident-professions";

interface SpriteSheet {
    path: string;
    columns: number;
}
const professionSprites: Partial<Record<ResidentProfession, SpriteSheet>> = {
    farmer: {
        path: "pack-01/MinifolksVillagers/Outline/MiniPeasant.png",
        columns: 6,
    },
    builder: {
        path: "pack-01/MinifolksVillagers/Outline/MiniWorker.png",
        columns: 6,
    },
    apprentice: {
        path: "pack-01/MinifolksVillagers/Outline/MiniWorker.png",
        columns: 6,
    },
    lumberjack: {
        path: "pack-02/Original/Outline/MiniLumberjack.png",
        columns: 7,
    },
    gatherer: {
        path: "pack-02/Original/Outline/MiniGatherer.png",
        columns: 10,
    },
    miner: { path: "pack-02/Original/Outline/MiniMiner.png", columns: 6 },
    hunter: { path: "pack-02/Original/Outline/MiniHunter.png", columns: 11 },
    blacksmith: {
        path: "pack-02/Original/Outline/MiniBlacksmith.png",
        columns: 10,
    },
};

interface ResidentSpriteProps {
    resident: Resident;
}

export function ResidentSprite({ resident }: ResidentSpriteProps) {
    const older = resident.ageBandId === "senior";
    const character = older
        ? resident.gender === "male"
            ? "OldMan"
            : "OldWoman"
        : resident.gender === "male"
          ? "VillagerMan"
          : "VillagerWoman";
    const profession =
        !older && resident.gender === "male" && resident.profession
            ? professionSprites[resident.profession]
            : undefined;
    const sheet = profession ?? {
        path: `pack-01/MinifolksVillagers/Outline/Mini${character}.png`,
        columns: 6,
    };
    return (
        <span className="resident-sprite" aria-hidden="true">
            <img
                src={`/characters/minifolks/${sheet.path}`}
                style={{ width: sheet.columns * 64 }}
                alt=""
                draggable={false}
            />
        </span>
    );
}
