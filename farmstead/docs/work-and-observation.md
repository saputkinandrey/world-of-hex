# Work portions, dated crops and observation

This update implements the user-approved corrections from prototype audit items
1-8. The previously reported documentation item 9 remains a separate scope.

## Minimum progress

`WorkProcess.minimumProgressPersonDays` is the common active-work contract.
Labour, inputs and output capacity are bounded before progress is quantized.
An allocation smaller than one portion consumes neither labour nor materials.
A final remainder can finish as a whole, but cannot be split further. Passive
processes follow elapsed time and are unaffected by active-work quantization.

- User decision: sowing portion = 0.1 prototype acre (400 m2), requiring 0.25
  person-day at the imported 2.5 person-days/acre norm.
- Prototype assumption: active production and construction use a reference
  0.25 person-day portion. This is not an additional LTC3 productivity norm.
- Hauling uses one trip with the existing 20 kg load as its portion; its labour
  depends on distance, speed and handling time. A complete small order can finish.
- The queue can allocate more than its ordinary round-robin quantum when a
  process requires a larger indivisible portion. Insufficient labour remains
  available to other eligible jobs; it is not banked into future weeks.

## Crop cohorts

A field remains one constructed site and one area allocation. Sowing creates
cohorts inside that field from actual completed work. All portions sown in one
week merge; a one-acre field has at most ten cohorts. Each cohort owns its area,
sowing week, growth, maturity, biomass, harvest progress and standing losses.
The field's display values are derived aggregates, not separate crop timelines.

Early cohorts grow and can be harvested while later cohorts are still growing
or the field is still being sown. The seasonal boundary fails only unripe cohorts.
Sowing and harvesting jobs share the queue and labour budget. The existing
weekly harvest limit belongs to the field and is shared among its ripe cohorts.
Cell biomass equals the sum of the field cohorts in that cell; clearing a field
removes only its own biomass and occupied area.

## Supply and production

`supply-demands.ts` adapts consumers into requirements. `supply-allocation.ts`
owns the common physical-stock and future-output ledger, source selection,
delivery reconciliation and producer requests. There are no separate supply
algorithms for sowing, construction and warehouse targets.

Actual consumers claim usable physical stocks by priority. Warehouse goals
describe the remainder after consumer claims, without locking stock away from
work. Local warehouse balances are accounted for before redistributing surplus
between warehouses, avoiding reciprocal replenishment. Future production claims
compete in the global priority order, including on-demand before low priority.

Existing deliveries and producers retain identity and spent work when only their
remaining quantity changes. Unneeded work is cancelled without refunds. Explicit
on-demand providers keep their configured priority; their effective priority is
the maximum of that setting and their current consumers' priorities. This demand
priority disappears when those consumers no longer need production.

Timber and water both use `ProductionRecipe` and `advanceProduction`. The timber
recipe specifies its raw input, recovery, offcuts and terrain change on depletion.
The executor applies recipe effects without a timber-specific execution branch.
The logging selection remains a UI intent for the currently available recipe.

## Observable snapshots

`ObservableValue` publishes cached immutable snapshots. Reading or subscribing
never starts planning or forecasting. The session commits a new forecast on an
effective game-state change; idempotent commands return the existing snapshot.
Work planning has its own dependency boundary, so a ration-only change does not
rebuild the current work queue. The forecast still reflects the changed ration.

Worker messages carry changed state branches, changed scenario fields and changed
cells. Unchanged references survive merging in the UI; cell updates maintain the
resource index. Inventory totals are cached by stored-resource index identity at publication,
not recalculated by property reads. React uses `useSyncExternalStore`; UI summary
calculations use explicit dependency-based memoization. UI navigation and map
movement do not send simulation commands.

The field list and construction catalogue share `MeasuredList`, which measures
actual row heights and available space. Both use the existing `usePagination`
and `PageControls`; empty and single-page lists retain their navigation controls.

## Units and starting grain

The UI derives field size, seed and labour norms and cell dimensions from their
definitions. Starting seeds use the required area already quantized by the field
plan to whole one-acre modules. The final combined food and seed stock is rounded
up to 10 kg, preserving the existing scenario rule. Seed 5 starts with 4200 kg.
