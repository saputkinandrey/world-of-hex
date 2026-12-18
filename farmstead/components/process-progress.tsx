import type { WorkProgress } from "../src/work-progress";
import { Meter } from "./ui-kit";
import { formatPersonDays } from "./format";

interface ProcessProgressProps {
    label: string;
    process: WorkProgress;
}
export function ProcessProgress({ label, process }: ProcessProgressProps) {
    return (
        <div>
            <p>
                {label}: {formatPersonDays(process.completedPersonDays)} /{" "}
                {formatPersonDays(process.requiredPersonDays)} трудодня
            </p>
            <Meter
                value={process.completedPersonDays}
                max={process.requiredPersonDays}
                label={label}
            />
        </div>
    );
}
