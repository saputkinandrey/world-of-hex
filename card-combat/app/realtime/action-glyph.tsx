import type { CombatPose } from "../../src/realtime-presentation";

interface GlyphProps {
    pose: CombatPose;
}
export function ActionGlyph({ pose }: GlyphProps) {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
        >
            {pose.includes("shield") ? (
                <>
                    <path d="M5 3h14v10c0 4-7 8-7 8s-7-4-7-8Z" />
                    <path d="M12 6v11M8 11h8" />
                </>
            ) : pose.includes("sword") ? (
                <>
                    <path d="m7 17 12-14 1 5L10 19M5 14l6 6M8 17l-5 5" />
                </>
            ) : pose === "move" ? (
                <path d="M3 12h18m-6-6 6 6-6 6" />
            ) : pose === "dodge" ? (
                <>
                    <path d="M4 16q8-14 16 0M4 12v5h5" />
                    <circle cx="12" cy="7" r="2" />
                </>
            ) : (
                <circle cx="12" cy="12" r="7" />
            )}
            {pose.endsWith("block") && <path d="m2 4 4 4M2 10h3M8 2v3" />}
        </svg>
    );
}
