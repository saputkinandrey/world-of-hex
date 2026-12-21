import type { FlowObserver } from "./process-runtime";
import { transformCell } from "./process-runtime";
import {
    physicalEntity,
    SOWN_SEED_ID,
    STANDING_GRAIN_ID,
    STANDING_STRAW_ID,
} from "./physical-entities";
import { STRAW_ID } from "./materials";
import {
    performFieldWork,
    DAYS_PER_WEEK,
    storedFoodMassKg,
    type FieldCampaign,
    type FieldWeekResult,
    type LabourBudget,
} from "@wohex/domain-data/economy";
import type { FarmsteadScenario, SettlementSite } from "./scenario-types";
import { currentWeekOfYear, currentYear } from "./agriculture";
import { getGoodMassKg } from "./catalog";
import { cellInventory, type CellInventories } from "./cell-inventory";
import { cellFoodStore } from "./local-food-storage";

interface LocalFieldsInput {
    onFlow?: FlowObserver;
    action?: "sowing" | "harvesting";
    campaign: FieldCampaign;
    scenario: FarmsteadScenario;
    sites: readonly SettlementSite[];
    inventories: CellInventories;
    elapsedDays: number;
    labourLimit: number;
    budget: LabourBudget;
}
interface LocalFieldsResult extends FieldWeekResult {
    inventories: CellInventories;
}
export function advanceLocalFields(input: LocalFieldsInput): LocalFieldsResult {
    const { scenario } = input;
    let inventories = input.inventories;
    let budget = input.budget;
    let seedConsumedKg = 0;
    let harvestedKg = 0;
    let fieldLossKg = 0;
    const completedFieldIds: string[] = [];
    const updated = new Map(
        input.campaign.plots.map((plot) => [plot.fieldId, plot]),
    );
    const ordered = [...input.campaign.plots].sort(
        (a, b) => Number(b.phase === "sowing") - Number(a.phase === "sowing"),
    );
    for (const plot of ordered) {
        const definition = scenario.fields.find(
            (field) => field.id === plot.fieldId,
        );
        if (!definition)
            throw new Error("Missing field location: " + plot.fieldId);
        const local = cellInventory(inventories, definition.tileId);
        const store = cellFoodStore(
            scenario,
            input.sites,
            definition.tileId,
            local.food,
        );
        const result = performFieldWork({
            workAction: input.action,
            campaign: { ...input.campaign, plots: [plot] },
            crop: scenario.crop,
            season: scenario.cropSeason,
            week: input.elapsedDays / DAYS_PER_WEEK + 1,
            year: currentYear(input.elapsedDays),
            weekOfYear: currentWeekOfYear(input.elapsedDays),
            budget,
            fieldLabourLimit: Math.max(
                0,
                input.labourLimit -
                    (budget.usedPersonDays - input.budget.usedPersonDays),
            ),
            availableSeedKg:
                (local.food[scenario.crop.goodId] ?? 0) *
                getGoodMassKg(scenario.crop.goodId),
            harvestCapacityKg: Math.min(
                plot.areaHectares * scenario.crop.grossYieldKgPerHectare,
                Math.max(
                    0,
                    store.capacityKg - storedFoodMassKg(local.food, store),
                ),
            ),
        });
        budget = result.budget;
        updated.set(plot.fieldId, result.campaign.plots[0]);
        const flow = (id: string, quantity: number) => ({
            entity: physicalEntity(id),
            quantity,
        });
        if (result.seedConsumedKg > 0)
            inventories = transformCell({
                id: "sow-barley",
                onFlow: input.onFlow,
                tileId: definition.tileId,
                inventories,
                inputs: [
                    flow(
                        scenario.crop.goodId,
                        result.seedConsumedKg /
                            getGoodMassKg(scenario.crop.goodId),
                    ),
                ],
                outputs: [flow(SOWN_SEED_ID, result.seedConsumedKg)],
            });
        if (result.harvestedKg > 0) {
            const straw = Math.max(
                0,
                plot.biomass.strawKg - result.campaign.plots[0].biomass.strawKg,
            );
            inventories = transformCell({
                id: "harvest-barley",
                onFlow: input.onFlow,
                tileId: definition.tileId,
                inventories,
                inputs: [
                    flow(STANDING_GRAIN_ID, result.harvestedKg),
                    flow(STANDING_STRAW_ID, straw),
                ],
                outputs: [
                    flow(
                        scenario.crop.goodId,
                        result.harvestedKg /
                            getGoodMassKg(scenario.crop.goodId),
                    ),
                    flow(STRAW_ID, straw),
                ],
            });
        }
        updated.set(plot.fieldId, result.campaign.plots[0]);
        seedConsumedKg += result.seedConsumedKg;
        harvestedKg += result.harvestedKg;
        fieldLossKg += result.fieldLossKg;
        completedFieldIds.push(...result.completedFieldIds);
    }
    const plots = input.campaign.plots.map(
        (plot) => updated.get(plot.fieldId)!,
    );
    const complete =
        input.campaign.plots.some(
            (plot) => !["harvested", "failed"].includes(plot.phase),
        ) &&
        plots.length > 0 &&
        plots.every((plot) => ["harvested", "failed"].includes(plot.phase)) &&
        plots.some((plot) => plot.phase === "harvested");
    return {
        campaign: {
            ...input.campaign,
            plots,
            lastHarvestYear: complete
                ? currentYear(input.elapsedDays)
                : input.campaign.lastHarvestYear,
        },
        budget,
        seedConsumedKg,
        harvestedKg,
        fieldLossKg,
        completedFieldIds,
        inventories,
    };
}
