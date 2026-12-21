import { summarizePopulation } from "@wohex/domain-data/economy";
import type { FarmsteadScenario } from "../src/scenario-types";
import { format } from "./format";

export function Population({ scenario }: { scenario: FarmsteadScenario }) {
    const summary = summarizePopulation(scenario.population);
    return (
        <section className="panel" id="population">
            <div className="section-heading">
                <div>
                    <p className="eyebrow">Жители поселения</p>
                    <h2>Население</h2>
                </div>
                <span className="large-count">{summary.residents}</span>
            </div>
            <div className="population-list">
                {scenario.population.map((group) => (
                    <div key={group.id} className="population-row">
                        <span>{group.ageBand.band}</span>
                        <div className="population-track">
                            <i
                                style={{
                                    width: `${summary.residents ? (group.count / summary.residents) * 100 : 0}%`,
                                }}
                            />
                        </div>
                        <strong>{group.count}</strong>
                    </div>
                ))}
            </div>
            <div className="population-totals">
                <div>
                    <strong>{format(summary.consumptionEquivalent)}</strong>
                    <span>потребительских эквивалента</span>
                </div>
                <div>
                    <strong>{format(summary.workforce)}</strong>
                    <span>трудовых эквивалента</span>
                </div>
            </div>
            <p className="muted">
                Труд учитывает возраст и уход за детьми. Назначение работников
                на посев и сбор доступно в разделе «Земледелие».
            </p>
            <details className="source-note">
                <summary>Как получены эти числа</summary>
                <p>
                    Возрастные пропорции — сохранённый столбец «Левктры» листа
                    «Семьи - Палладия». В новом старте состав семей
                    рандомизируется по этим пропорциям. Потребление: взрослые
                    ×1, дети 6–11 ×0,8, подростки ×1. Дети 0–5 ×0.
                </p>
                <p>
                    Труд: взрослые ×1, дети 0–5 ×−0,25, дети 6–11 ×0,25,
                    подростки ×0,75. Отрицательный вклад означает нагрузку по
                    уходу.
                </p>
            </details>
        </section>
    );
}
