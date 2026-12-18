import { useState } from "react";
import { createRoot } from "react-dom/client";
import { HelpView } from "../../components/help-view";
import { KitButton } from "../../components/ui-kit";
import { createSettlerScenario } from "../../src/scenarios/settlers";

const articles = [
    {
        id: "start",
        title: "Документ со сносками",
        markdown:
            "# Проверка документа\n\nСемей: {{householdCount}}. Первое примечание[^первое].\n\n" +
            Array.from(
                { length: 8 },
                (_, index) =>
                    `Абзац ${index + 1}. ` +
                    "Текст для проверки перехода между страницами. ".repeat(9),
            ).join("\n\n") +
            "\n\nВторое примечание[^b] и повторное первое[^первое].\n\n[^первое]: Первое пояснение.\n[^b]: Второе пояснение.",
    },
];
function Fixture() {
    const [scenario, setScenario] = useState(() => createSettlerScenario(5));
    return (
        <div className="hex-game kit-frame">
            <header className="hex-header">Проверка справки</header>
            <nav className="hex-navigation">
                <KitButton
                    onClick={() =>
                        setScenario((before) => ({
                            ...before,
                            tiles: [...before.tiles],
                        }))
                    }
                >
                    Обновить местность
                </KitButton>
                <KitButton
                    onClick={() =>
                        setScenario((before) => ({
                            ...before,
                            households: [
                                ...before.households,
                                before.households[0],
                            ],
                        }))
                    }
                >
                    Добавить семью
                </KitButton>
            </nav>
            <main className="hex-content">
                <section className="hex-screen">
                    <h1>Справка</h1>
                    <HelpView scenario={scenario} helpArticles={articles} />
                </section>
            </main>
            <footer className="hex-footer">
                <div>
                    Подготовок: <output data-testid="preparations">0</output>
                </div>
                <div>
                    Время подготовки, мс:{" "}
                    <output data-testid="preparation-time">0</output>
                </div>
            </footer>
        </div>
    );
}
createRoot(document.getElementById("fixture")!).render(<Fixture />);
