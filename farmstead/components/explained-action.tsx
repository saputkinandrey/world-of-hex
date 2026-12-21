import { useId, type ReactNode } from "react";
import { KitButton } from "./ui-kit";

interface ExplainedActionProps {
    children: ReactNode;
    reason: string | null;
    onClick: () => void;
    primary?: boolean;
    icon?: number;
}
export function ExplainedAction({
    children,
    reason,
    onClick,
    primary,
    icon,
}: ExplainedActionProps) {
    const id = useId();
    return (
        <div className="explained-action">
            <KitButton
                primary={primary}
                icon={icon}
                disabled={reason !== null}
                aria-describedby={reason ? id : undefined}
                onClick={onClick}
            >
                {children}
            </KitButton>
            {reason && (
                <p id={id} className="kit-caption">
                    {reason}
                </p>
            )}
        </div>
    );
}
