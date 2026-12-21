import {
    SOIL_RED_ID,
    SOIL_GREEN_ID,
    SOIL_BLUE_ID,
} from "../src/physical-entities";
import { format } from "./format";
import { Meter } from "./ui-kit";

interface SoilFertilityProps {
    resources: Readonly<Partial<Record<string, number>>>;
}

export { SOIL_NUTRIENT_IDS } from "../src/resource-ids";
const channels = [
    { id: SOIL_RED_ID, color: "red", label: "Красное" },
    { id: SOIL_GREEN_ID, color: "green", label: "Зелёное" },
    { id: SOIL_BLUE_ID, color: "blue", label: "Синее" },
];

export function soilChannelLabel(id: string): string {
    const channel = channels.find((entry) => entry.id === id);
    if (!channel) throw new Error("Unknown soil nutrient channel: " + id);
    return channel.label;
}

export function SoilFertility({ resources }: SoilFertilityProps) {
    return (
        <div className="soil-fertility" aria-label="Плодородие почвы">
            <strong>Плодородие почвы</strong>
            {channels.map(({ id, color, label }) => (
                <div className={`soil-channel soil-${color}`} key={id}>
                    <span>{label}</span>
                    <Meter
                        value={resources[id] ?? 0}
                        max={100}
                        label={`Плодородие: ${label.toLowerCase()}`}
                    />
                    <b>{format(resources[id] ?? 0)}%</b>
                </div>
            ))}
        </div>
    );
}
