import { resourceAmountLabel } from "./resource-amount";
import { resourceName } from "../src/cell-inventory";
interface ConsumedResourcesProps {
    quantities: Readonly<Record<string, number>>;
}
export function ConsumedResources({ quantities }: ConsumedResourcesProps) {
    const entries = Object.entries(quantities).filter(
        ([, quantity]) => quantity > 0,
    );
    if (!entries.length) return null;
    return (
        <p>
            Израсходовано:{" "}
            {entries
                .map(
                    ([id, quantity]) =>
                        `${resourceName(id)} — ${resourceAmountLabel(id, quantity)}`,
                )
                .join("; ")}
            .
        </p>
    );
}
