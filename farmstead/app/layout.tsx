import type { ReactNode } from "react";
import "./game-ui.css";

export const metadata = {
    title: "Новый хутор — World of Hex",
    description: "Поселенцы, земледелие и строительство. Farmstead 0.3.0.",
};
interface LayoutProps {
    children: ReactNode;
}
export default function Layout({ children }: LayoutProps) {
    return (
        <html lang="ru">
            <body>{children}</body>
        </html>
    );
}
