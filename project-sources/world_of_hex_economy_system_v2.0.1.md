---
doc_id: woh-economy-system
version: 2.0.1
status: draft
date: 2026-09-11
supersedes: null
merged_from:
  - woh-economy-production-process@1.0.0
  - woh-economy-vertical-slice@1.0.0
  - woh-economy-projects-components-skill@1.1.0
  - woh-economy-house-processes@1.0.0..1.6.1
  - woh-economy-document-versioning@1.0.0
change_type: scope-correction
breaking_changes:
  - ProductionProcessDefinition with nested Operations is replaced by minimal reusable ProcessDefinition plus Project/ProcessGraph.
  - ResourcePatch is no longer a fundamental base type; natural patches are Resource instances/presets.
  - ProductLot is replaced at the definition level by GoodDefinition; runtime inventory representation remains intentionally minimal.
  - Resource is stationary; Transport moves Goods, not Resources.
  - ProcessTarget is not a separate fundamental entity.
  - PF semantics are normalized: dimensional geometry belongs to presets; PF is dimensionless occupancy in the range 0..1.
  - Material conservation is mandatory for modeled material flows.
---

# World of Hex — Economy System v2.0.0

## Unified physical-economy architecture

**Primary prototype:** Leuctra / Левктры  
**Primary numerical reference:** GURPS Low-Tech Companion 3: Daily Life and Economics  
**Scope:** physical production, labor, resources, goods, manufactured objects, construction, transport, environment and process graphs.

This document is the consolidated successor of the economy documents listed in `merged_from`.

It is not a mechanical concatenation. Where older documents conflict with later architecture, v2 explicitly resolves the conflict and preserves the latest agreed invariant.

---

# 0. Core philosophy

The economy is simulated first as a physical system.

```text
demography
→ available labor
→ work allocation
→ Processes / Projects
→ Resources and Goods
→ physical stocks
→ consumption
→ shortages / surpluses
```

Money, prices, wages, taxes and trade are downstream layers.

The existing Roleplaying.xlsx trading system remains valuable legacy functionality, but **prices are not part of the physical production core** and are not merged into `GoodDefinition` in v2.

The central production principle remains:

> **A profession does not produce a product. A Process consumes labor and interacts with Resources, Goods, Means and Conditions.**

Occupation primarily supplies:

```text
skills
long-term labor priorities
social role
qualification
```

It does not contain fixed annual productivity such as:

```text
Farmer = 3000 lb/year
```

---

# 1. Canonical entity map

The v2 core separates physical substance, economic mobility, stationary world state and constructed structure.

```text
Material
    physical properties of substance

GoodDefinition
    movable economic form

ResourceDefinition / ResourceInstance
    stationary local quantity or state

ManufacturedObjectDefinition / ManufacturedObject
    physical structure of an artificial object

ProcessDefinition / ProcessInstance
    reusable operation / concrete execution

Project
    dependency graph of Processes

GeometryPreset + PF
    bridge from simplified geometry to physical material volume

EnvironmentState
    ambient conditions read by Processes
```

These roles are orthogonal rather than a deep inheritance hierarchy.

Examples:

```text
Oak
    Material

Oak Log
    GoodDefinition

Iron Shovel
    ManufacturedObjectDefinition
    GoodDefinition

House
    ManufacturedObjectDefinition
    represented spatially as a stationary Resource at its location

Cart
    ManufacturedObjectDefinition
    GoodDefinition
    Means for Transport
```

A physical definition answers:

> What is this thing made of and how is it structured?

A Good answers:

> In what movable economic form does it exist?

A Resource answers:

> What stationary quantity/state exists at this location?

---

# 2. Four universal factors of a Process

Every Process should remain explainable through four top-level groups.

```text
1. BASE
   What is available to exploit, transform or act upon?

2. LABOR
   Who works, how much labor exists and with what qualification?

3. MEANS
   What tools, animals, machines and infrastructure are used?

4. CONDITIONS
   How favorable are the current circumstances?
```

These are a diagnostic/player-facing ontology, not a demand that every Process use one identical numerical formula.

Examples:

```text
Farming:
    Base       = land/resource state + seed Goods
    Labor      = farm labor
    Means      = plow + draft animals + irrigation
    Conditions = fertility + temperature + light + moisture

Fishing:
    Base       = fish Resource
    Labor      = fisher labor
    Means      = net + boat
    Conditions = abundance + water + weather

Craft:
    Base       = input Goods
    Labor      = skilled worker + helpers
    Means      = tools + workshop
    Conditions = input quality + equipment state + environment
```

The four questions are:

```text
Что мы имеем?
Кто это будет делать?
Чем?
Насколько хорошо это получится?
```

---

# 3. Process and Project

## 3.1. ProcessDefinition

In v2, `ProcessDefinition` is the **smallest economically meaningful reusable operation**.

It has a physically meaningful input/output relationship and can be assigned labor, Means, Conditions and a quantitative model.

Canonical shape:

```text
ProcessDefinition:
    id
    name

    inputs[]
    outputs[]
    means[]

    labor_model
    conditions
    quantity_model

    required_skill?
    reference_skill?
    outcome_effects?

    execution_mode
```

The canonical flow interface is deliberately small:

```text
inputs[]
outputs[]
means[]
```

There are no separate core arrays for:

```text
consumed_goods
produced_goods
consumed_resources
produced_resources
waste
reusable_returns
```

Every referenced entity already carries its own type.

`inputs` mean what enters the process.

`outputs` mean what leaves the process.

`means` participate in the operation but are not part of the ordinary material flow.

## 3.2. ProcessInstance

A `ProcessInstance` is a concrete execution of a ProcessDefinition:

```text
ProcessInstance:
    definition
    location
    parameters

    assigned_workers
    assigned_means

    progress
    condition

    current stage/state if needed
```

Examples:

```text
ProcessDefinition:
    CutAndShapeWood

ProcessInstance:
    shaping timber for House #17
    in Leuctra
    using workers A/B/C
```

## 3.3. Execution modes

The old `Operation` taxonomy is retained as execution behavior of ProcessDefinitions rather than as another mandatory nested layer.

Useful modes:

```text
ACTIVE
    requires active labor

PASSIVE
    requires calendar time, little labor

MAINTENANCE
    recurring work preserving condition

BATCH / TRANSFORMATION
    transforms a bounded quantity of inputs into outputs
```

A complex technology is a graph of Processes, not necessarily one Process with nested Operations.

## 3.4. Project

`Project` is an oriented dependency graph of ProcessInstances leading to creation, modification or repair of a complex target.

```text
Project
├── Process A
├── Process B depends on A
├── Process C depends on A
└── Process D depends on B + C
```

Independent branches may run in parallel.

This is essential for:

```text
construction
shipbuilding
machine production
repair
agriculture with multiple stages
ceramics
brewing
```

The same Project engine is used for manufacture and repair.

---

# 4. Resources

## 4.1. Canonical definition

> **Resource is a stationary quantity or state, bound to a location, that a Process can consume, produce or account for.**

Current hard rule:

```text
All Resources are stationary.
Movable extracted/produced quantities are Goods.
```

This assumption must be encapsulated inside the Resource subsystem.

Future migrating Resources may be added by extending that subsystem rather than scattering special cases through the economy.

## 4.2. Resource is not synonymous with natural deposit

Natural examples:

```text
Clay Deposit
Forest
Fish Population
Game Population
Buildable Space
Atmospheric Mana
Air
```

Artificial or state-like examples:

```text
Marked Site
Excavated Site
Foundation
Field
Pasture
Road
Building
Smoke
```

Thus the same core mechanism can represent:

```text
useful stock
capacity
territorial state
pollutant
magic field
```

without new fundamental entity types.

## 4.3. Runtime structure

Minimum runtime representation:

```text
ResourceInstance:
    definition
    location
    quantity / state

    capacity?        # where meaningful
    regeneration?   # where meaningful
    quality?        # where meaningful
```

## 4.4. ResourcePatch migration

The old `ResourcePatch` concept is retained as a natural-resource specialization/preset of ResourceInstance.

Legacy:

```text
ResourcePatch:
    current
    capacity
    regeneration
    base quality
```

v2 interpretation:

```text
ResourceInstance:
    definition = FishPopulation / ClayDeposit / Forest / ...
    location
    quantity
    capacity
    regeneration_model
    product_quality_base
```

`ResourcePatch` is therefore no longer a separate fundamental base type.

## 4.5. Regeneration

Supported conceptual regeneration models remain:

```text
none
linear
seasonal
logistic
custom
```

Examples:

```text
clay / stone     → none at human timescale
berries          → seasonal
forest           → slow growth
fish / game      → population model
atmospheric mana → setting-specific regeneration / diffusion
smoke            → decay / dispersion
```

For renewable biological stock a logistic model remains valid where appropriate:

```text
regeneration =
    r × current × (1 - current / capacity) × dt
```

The function is content-specific, not mandatory for all Resources.

## 4.6. BuildableSpace

Map-cell area is not identical to buildable land.

```text
Cell.area
```

is geometric area.

```text
BuildableSpace Resource
```

is the amount sufficiently level/clear/suitable for construction.

In hilly terrain it may be much smaller than the full cell.

The exact suitability model is deferred.

---

# 5. Goods

## 5.1. Canonical definition

> **Good is the movable economic form in which something can be stored, transported, consumed, produced or exchanged.**

Goods are not defined by price.

```text
GoodDefinition:
    id
    name
    category

    quantity_unit:
        mass
        volume
        count

    material_composition

    manufactured_object_definition?  # optional
    unit_mass?                        # optional
    unit_volume?                      # optional
```

## 5.2. Material is not Good

Same Material can have many distinct Goods.

```text
Material:
    Wood / Oak

Goods:
    Oak Log
    Thin Oak Plank
    Medium Oak Plank
    Thick Oak Plank
    Small Oak Beam
    Large Oak Beam
    Firewood
    Wood Chips
```

The distinction matters because Goods may differ in:

```text
use
shape
processing history
transport behavior
storage
unit mass/volume
downstream recipes
```

without requiring different Materials.

## 5.3. Tools and equipment are Goods

Examples:

```text
Shovel
Pick
Axe
Adze
Saw
Mallet
Trowel
Basket
Rope
Sledge
Cart
Wagon
```

A tool may simultaneously be:

```text
GoodDefinition
ManufacturedObjectDefinition
Means for Process
```

## 5.4. Prices are downstream

`GoodDefinition` does not contain:

```text
current regional price
dynamic price state
transaction price
```

The existing Roleplaying.xlsx trading system is a later consumer of stable `good_id`.

Conceptually:

```text
GoodDefinition
→ Regional / Local Market State
→ Dynamic Price
→ Transaction Price
```

No market-price rewrite is part of v2.

## 5.5. Runtime lots / stocks

The old `ProductLot` supplied useful runtime semantics:

```text
product
quantity
quality
```

v2 retains the requirement that concrete movable output has:

```text
GoodDefinition
quantity
quality/state where relevant
current location
```

The final inventory/ownership/reservation container is intentionally **not fixed yet**.

This avoids prematurely committing to `Stock`, `Lot`, `Stack` or another CMS/runtime representation.

Quantity and quality remain independent.

Examples:

```text
small stock, high quality
large stock, poor quality
```

A Resource or Good quantity does not implicitly determine quality.

---

# 6. Material and ManufacturedObject

## 6.1. Material

`Material` stores physical properties of substance, not economic identity.

Likely responsibilities include, as content requires:

```text
density
physical/thermal properties
combustibility
strength
other material behavior
```

The schema should remain extensible rather than requiring every property for every material.

## 6.2. ManufacturedObject

`ManufacturedObject` is the universal physical representation for an artificial object of any scale.

Examples:

```text
nail
shovel
door
cart
steam engine
house
bridge
ship
```

Minimum properties:

```text
ManufacturedObject:
    definition
    SM
    mass
    material / material composition
    quality
    condition
    components[]
```

`quality` means how well the object was made.

`condition` means its present physical state.

## 6.3. Composite pattern

Components are child ManufacturedObjects, not a separate fundamental physical class.

```text
ManufacturedObject
├── ManufacturedObject
├── ManufacturedObject
│   ├── ManufacturedObject
│   └── ManufacturedObject
└── ManufacturedObject
```

Relationship:

```text
ComponentRelation:
    parent
    child
    role
    quantity
    connection
    criticality
```

Target complexity per level:

```text
usually 3–10 direct components
```

When significantly more are present, group them into meaningful subassemblies.

A useful heuristic:

```text
direct subassembly ≈ 1–2 SM below parent
```

This is not a hard rule.

## 6.4. Orthogonal economic/spatial roles

The physical object definition is separate from whether the object is economically movable or spatially fixed.

Examples:

```text
Cart
    ManufacturedObject
    Good

House
    ManufacturedObject
    stationary Resource at its location

Foundation
    ManufacturedObject component
    may also appear as the stationary construction-state Resource
```

This avoids separate fundamental production models for Item, Building, Machine and Ship.

---


## 6.5. Functional roles

There is no mandatory universal enum of component roles.

Roles are extensible content.

For a machine:

```text
Input
Processing
Output
Interface
Structure
```

For a building:

```text
Foundation
Primary Structure
Envelope
Roof Structure
Roof Covering
Openings
Internal Partition
Floor
Utility / Hearth
Finish
```

`functional_role` helps decomposition and repair but does not create a new physical class.

## 6.6. Quality propagation

Quality emerges bottom-up:

```text
raw material quality
→ component production quality
→ component quality
→ assembly quality
→ integration quality
→ parent object quality
```

Do not blindly average all child quality values.

`ComponentRelation.criticality` or a later equivalent mechanism should allow a functionally critical weak component to dominate the parent result.

Example:

```text
good boiler
+ poor pipes
+ good assembly

≠ automatically "average engine"
```

`quality` remains distinct from `condition`.

## 6.7. Manufacture and repair use the same Project engine

Repair does not require a separate economy.

Conceptually:

```text
Diagnose
→ identify damaged child ManufacturedObjects
→ repair / remanufacture required amount
→ install
→ integration test
```

A useful scale relation from the legacy steam-engine model:

```text
repair_amount =
    component_mass × damaged_fraction
```

If an adequate blueprint already exists, Design may be skipped.

Otherwise repair can invoke the same Design Process used for new manufacture.

Some production/install operations may have both:

```text
minimum batch/setup time
mass-dependent time
```

so a generic time model may take the form:

```text
time =
    max(
        minimum_batch_time,
        quantity × quantity_rate
    )
```

where supported by the particular technology.

---

# 7. Geometry presets and PF

## 7.1. Purpose

Where detailed geometry is not required by the current simulation depth, it is hidden inside a preset/resolver.

Canonical principle:

> **Dimensional geometry belongs to the preset. PF remains a dimensionless occupancy coefficient.**

The stable downstream interface is:

```text
preset + instance parameters
→ ReferenceVolume

ReferenceVolume × PF
→ occupied MaterialVolume

MaterialVolume × density
→ MaterialMass
```

## 7.2. PF definition

PF is the fraction of the chosen ReferenceVolume occupied by the relevant material/structure.

```text
0 <= PF <= 1
```

For ordinary Euclidean geometry, `PF > 1` is invalid.

It indicates one of:

```text
wrong ReferenceVolume
double-counted material
overlapping sibling geometry
unit mismatch
missing decomposition
explicit non-Euclidean/special physics
```

Do not silently clamp invalid PF to 1.

## 7.3. PF = 1

`PF = 1` is correct only when the selected ReferenceVolume is completely filled by the material in question.

Examples:

```text
solid ingot with reference volume equal to ingot volume:
    PF = 1

solid layer whose reference volume exactly matches the layer:
    PF = 1
```

A monolithic material may still have `PF < 1` if the selected ReferenceVolume intentionally includes empty space between separate structural parts.

## 7.4. Multi-material objects

For non-overlapping materials in the same ReferenceVolume:

```text
sum(material_PF) <= total_structure_PF <= 1
```

The remaining volume may be:

```text
air
voids
pores
technological gaps
```

## 7.5. Progressive detail

The same downstream interface supports different detail levels:

```text
Level 0:
    PF manually assigned

Level 1:
    PF selected from preset

Level 2:
    PF resolved from a few parameters

Level 3:
    PF derived from detailed geometry

Level 4:
    PF derived from a full structural model
```

No downstream production logic changes as detail deepens.

This principle should be used **wherever possible**, not only for buildings.

Potential applications:

```text
foundation
wall system
roof structure
roof covering
floor / ceiling
ship hull
decks / bulkheads
boiler shell
tank
frame
porous material
```

## 7.6. Preset scope rule

Geometry presets define reusable construction/technology/culture patterns.

They may contain dimensional parameters needed to resolve `ReferenceVolume`, while PF remains dimensionless:

```text
GeometryPreset(instance_parameters)
→ ReferenceVolume

ReferenceVolume × PF
→ MaterialVolume
```

A preset must not be identified with one particular building, footprint, foundation size or test calculation.

Concrete dimensions belong to an instance or to a separate worked example.

The core system should therefore contain rules such as:

```text
FoundationPreset:
    dimensional parameters
    PF / PF resolver
```

but not canonical values derived from one specific house.

## 7.7. Sanity checks

Geometry/PF must handle at least:

```text
solid object
thin shell
porous/foam material
building structure
```

with plausible material volume and no violation of `PF <= 1`.

---

# 8. Process flow and conservation

## 8.1. Typed flows

A flow entry references an entity and quantity.

```text
FlowEntry:
    entity
    quantity
```

The entity itself tells the engine whether it is:

```text
Good
Resource
```

and what conservation dimensions it participates in.

## 8.2. No special waste channel

Waste is not a special core type.

If it matters, it is a normal output.

Example:

```text
SawLog

inputs:
    Log

outputs:
    Plank
    Sawdust
    Wood Offcuts
```

Likewise, reusable material is simply an output which a later Process accepts.

Example:

```text
Gold Casting

inputs:
    Gold Alloy 25.0 g

outputs:
    Gold Ring   10.0 g
    Gold Sprue  14.8 g
    Gold Residue 0.2 g
```

There is no `reusable_returns[]`.

There should be no abstract output called merely:

```text
Metal Loss
```

If a modeled mass leaves useful stock, represent its physical destination where material significance warrants it:

```text
residue
dust
slag
ash
smoke
vapour
contamination
```

## 8.3. Mandatory mass conservation

For material flows:

```text
sum(material_mass(inputs))
=
sum(material_mass(outputs))
```

within a small numerical/source-data tolerance.

A 100 kg sword cannot be produced from 1 kg of ingot.

A 10 g ring should not require 100 g of gold unless the remaining 90 g are explicitly present as reusable or lost outputs.

## 8.4. Atmosphere and environment in conservation

If atmosphere materially adds or receives significant mass, model it as ordinary Resources.

Example:

```text
FireCeramic

inputs:
    DryBrick Good
    Firewood Good
    Air Resource

outputs:
    FiredBrick Good
    Ash Good
    Smoke Resource
```

UI does not need to emphasize ambient Air for every furnace.

Its presence is valuable because:

```text
mass validator closes
ventilation can matter
smoke can accumulate
environmental effects emerge
```

## 8.5. Atmospheric mana

Atmospheric Mana naturally uses the same Resource mechanism.

Example:

```text
AtmosphericMana Resource:
    location
    current_amount
    capacity
    regeneration
```

A magic Process may:

```text
consume it
produce it
read it as a Condition
```

This allows:

```text
local mana depletion
regeneration
competition for mana-rich locations
industrial limits
local magical side effects
```

Mana does not need to be measured in kilograms.

It may use a separate conservation/regeneration dimension.

## 8.6. Conservation dimensions

Not every Resource participates in mass balance.

Examples:

```text
Clay Deposit:
    material mass

Air:
    material mass

Smoke:
    material mass

Buildable Space:
    no material mass

Marked Site:
    no material mass

Atmospheric Mana:
    mana dimension
```

The validator checks only dimensions declared by the referenced entities.

v2 requires mass conservation for modeled material flows.

Future dimensions may include:

```text
mana
energy
charge
```

without changing `inputs / outputs / means`.

## 8.7. Quantity model research standard

For a material-transforming Process, research should seek:

```text
input mass/volume
primary output mass/volume
useful byproducts
recoverable residues
environmental outputs
realistic yield range
main reasons for variation
```

Keep distinct:

```text
research range
game baseline
```

The game baseline is selected inside a realistic range and must satisfy conservation rules.

Core principle:

> **Yield describes where material goes; it does not make material disappear.**

---

# 9. Labor

## 9.1. Labor unit

For the current production calibration:

```text
1 person-day = 8 person-hours
```

Fractional person-days are allowed.

A worker provides available labor time rather than directly generating output.

```text
worker:
    available_labor
    skills
    physical characteristics
    occupation priorities
```

## 9.2. Occupation

Occupation can define:

```text
skills
preferred jobs
long-term allocation priorities
social role
```

It is not a fixed productivity generator.

## 9.3. Labor capacity vs skill capacity

Distinguish:

```text
labor_capacity
    total available person-hours

skill_capacity
    available hours with required qualification
```

Many helpers do not automatically replace a skilled worker.

Processes may specify:

```text
skilled slots
helper slots
supervision ratio
maximum parallel crews
```

---

# 10. GURPS skill in macro-simulation

## 10.1. No individual rolls required

Workers retain ordinary GURPS-compatible skills.

Processes define:

```text
required_skill
reference_skill
```

`required_skill` determines qualification.

`reference_skill` is the skill level for which the source baseline throughput is calibrated.

## 10.2. Effective skill

```text
effective_skill =
    worker_skill
    + tool_modifier
    + supervision_modifier
    + task_modifier
    + haste_modifier
    + other_GURPS_modifiers
```

Skill remains inside `LABOR`.

Conditions are not automatically skill modifiers.

## 10.3. Long-work outcome model

For long work:

```text
Critical Success = 150% normal contribution
Success          = 100%
Failure          = 50%
Critical Failure = 0%
```

Expected critical-failure rework uses:

```text
2d hours average = 7 hours
```

with an 8-hour reference person-day:

```text
7 / 8 = 0.875 nominal person-day
```

## 10.4. Normalized productivity

Do **not** multiply source throughput directly by success probability.

The source baseline already assumes a competent professional.

Use:

```text
skill_productivity_factor =
    ExpectedNetProgress(actual_effective_skill)
    /
    ExpectedNetProgress(reference_skill)
```

For `reference_skill = 12`, the retained v1 calibration table is:

| Effective skill | Crit success | Success | Failure | Crit failure | Expected gross progress | Expected net progress | Relative to skill 12 |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 8 | 1.85% | 24.07% | 72.22% | 1.85% | 0.630 | 0.613 | 0.718 |
| 9 | 1.85% | 35.65% | 60.65% | 1.85% | 0.688 | 0.671 | 0.786 |
| 10 | 1.85% | 48.15% | 48.15% | 1.85% | 0.750 | 0.734 | 0.859 |
| 11 | 1.85% | 60.65% | 35.65% | 1.85% | 0.812 | 0.796 | 0.932 |
| 12 | 1.85% | 72.22% | 24.07% | 1.85% | 0.870 | 0.854 | 1.000 |
| 13 | 1.85% | 81.94% | 14.35% | 1.85% | 0.919 | 0.903 | 1.057 |
| 14 | 1.85% | 88.89% | 7.41% | 1.85% | 0.954 | 0.938 | 1.098 |
| 15 | 4.63% | 90.74% | 2.78% | 1.85% | 0.991 | 0.975 | 1.141 |
| 16 | 9.26% | 88.89% | 1.39% | 0.46% | 1.035 | 1.031 | 1.207 |
| 17 | 9.26% | 88.89% | 1.39% | 0.46% | 1.035 | 1.031 | 1.207 |

Standard GURPS critical-success/failure rules are used when generating these probabilities.

Thus:

```text
effective_throughput =
    source_baseline_throughput
    × skill_productivity_factor
```

preserves the source value at reference skill.

## 10.5. Outcome profile

Keep the outcome distribution available even when throughput uses expectation.

A Process may map outcomes to:

```text
progress
material loss
quality
component condition
accident risk
rework
defects
```

The ProcessDefinition determines these effects.

## 10.6. Quality

Quality is distinct from progress and condition.

Crafting may use expected GURPS quality-grade distributions where useful:

```text
Cheap
Good
Fine
Very Fine
Junk
```

This is process-specific, not universal.

---

# 11. Progress, condition and time

Long or biological processes should keep at least:

```text
progress
condition
```

`progress` = how far the process has advanced.

`condition` = how much of its potential remains healthy/intact.

Examples:

```text
mild drought:
    progress slower

severe drought:
    progress slower
    condition decreases

flood:
    progress may stop
    condition decreases rapidly
```

This distinguishes delay from irreversible damage.

Passive calendar time must remain separate from active labor.

Examples:

```text
crop growth
wood seasoning
brick drying
pottery drying
fermentation
population regeneration
```

Workers may perform other jobs during passive progress.

---

# 12. Environment and climate

Production should not be hard-coded to calendar months.

Pipeline:

```text
geography
→ climate
→ seasonal norms
→ current weather
→ EnvironmentState
→ Process response
```

Core environmental factors include:

```text
soil_fertility
temperature
illumination
moisture
```

Processes/species define their own response functions.

A simple response profile may use:

```text
0                    <= lethal_min
linear 0 → 1         lethal_min .. optimum_min
1                    optimum range
linear 1 → 0         optimum_max .. lethal_max
0                    >= lethal_max
```

Weather changes physical conditions, not named production outputs directly.

Examples:

```text
Drought
→ moisture decreases
→ crop growth/condition responds

Irrigation
→ transfers water
→ moisture increases
→ crop responds

Clouds
→ illumination decreases

Heat
→ temperature rises
→ evaporation may rise
```

Thus one weather system can affect crops, pasture, forests and wild plants differently through their own response parameters.

---

# 13. Production constraints

A Process may be limited by independent capacities:

```text
labor
skill capacity
land/resource quantity
raw material
water
tools
draft animals
equipment throughput
crew geometry
infrastructure
environmental conditions
passive time
```

Actual scale is set by the most restrictive active bottleneck.

Conceptually:

```text
process_scale =
    min(
        resource_capacity,
        labor_capacity,
        means_capacity,
        other hard capacities
    )
```

Then output is modified by process-specific yield/condition logic.

This is not one mandatory formula for every Process.

---

# 14. Transport

## 14.1. Spatial rule

Resources do not move.

Transport moves Goods.

For an artificial movable object, movement occurs through its Good representation.

Examples:

```text
ClayDeposit Resource
    ↓ extraction
RawClay Good
    ↓ Transport
RawClay Good at destination
```

```text
Forest Resource
    ↓ FellTree
Log Good
    ↓ Transport
Log Good at site
```

The old phrase:

```text
same Resource at destination
```

is superseded.

## 14.2. Divisible vs indivisible cargo

Same Transport Process handles both.

Divisible cargo:

```text
earth
sand
grain
small rubble
water
```

is split into transport loads defined by baskets, sacks, carts, wagons, etc.

Indivisible cargo:

```text
boulder
log
beam
millstone
machine component
```

uses its own mass and SM.

## 14.3. Basic Lift

For each worker:

```text
BL = ST² / 5 lb
```

For direct handling of one indivisible object, sum BL of workers who can physically contribute.

## 14.4. Handling slots

```text
handling_slots(SM) =
    sr_table_range(SM + 2)
```

Control values:

```text
SM -2 → 2
SM -1 → 3
SM  0 → 5
SM +1 → 7
SM +2 → 10
```

Workers beyond handling slots may:

```text
relieve the team
prepare the path
operate equipment
handle other units
form parallel teams
```

but do not add direct BL to that object.

## 14.5. Feasibility before throughput

Order:

```text
1. Determine object/load.
2. Determine handling slots if indivisible.
3. Select direct team.
4. Sum BL.
5. Apply Means / mechanical advantage.
6. Check physical feasibility.
7. Only then calculate throughput.
```

If infeasible:

```text
progress = 0
```

Arbitrary labor-hours cannot overcome an impossible handling geometry.

## 14.6. Means

Means may change feasibility, not merely add a percentage bonus.

Examples:

```text
poles / stretcher
lever
sledge
rollers
cart
wagon
draft animals
lifting/hauling devices
```

Use GURPS mechanical advantage where suitable.

## 14.7. Height transition difficulty

Terrain height uses an abstract logarithmic index:

```text
height ∈ [-10 .. +10]
0 = sea level
```

The final meter mapping is not part of v2 core.

Movement uses one directed matrix:

```text
height_difficulty[from_height][to_height]
```

The matrix represents terrain transition difficulty only.

It does not multiply into separate matrices for:

```text
walking
cart
climbing
pack animal
specific tools
```

Those act as external modifiers.

The matrix is directional:

```text
height_difficulty[A][B]
may differ from
height_difficulty[B][A]
```

Control example:

```text
3 → 4:
    difficulty 2

4 → 3:
    difficulty 1
```

Difficulty-to-effort/time scale:

```text
0 → ×1
1 → ×1.5
2 → ×2
3 → ×3
4 → ×5
5 → ×7
6 → ×10
7 → ×15
8 → ×20
9 → ×30
```

Even difficulty 1 has an economic cost.

External modifiers may come from:

```text
road
trail
stairs / terracing
rope
climbing gear
special equipment
Advantages such as Clinging
Disadvantages
weather
```

Exact modifier values and the complete 21×21 matrix remain open content/calibration.

A transition unavailable to ordinary travel may become possible through sufficient specialized Means/traits; unavailability is not necessarily absolute geography.

---

# 15. House construction vertical slice

## 15.1. Role

The house is a stress-test for:

```text
Resources
Goods
ManufacturedObject/Composite
PF/presets
Process graphs
skill capacity
transport
passive time
mass accounting
```

The control building is not a universal/canonical house for every culture.

A worked example may choose any concrete dimensions and construction recipe needed to test the architecture.

Such dimensions are test content, not canonical properties of the economy system.


## 15.2. BuildingSpecification

A building Project receives a specification/preset set that defines only the parameters needed at the current simulation depth.

Typical fields may include:

```text
length / width / height
construction culture / technology presets
foundation preset
wall preset
roof preset
floor / ceiling presets
openings
internal partitions
material strategy
required components
```

Detailed structural geometry does not need to be exposed if the relevant preset can resolve the stable intermediate quantities:

```text
ReferenceVolume
PF
required Goods / Resources
Process requirements
```

## 15.3. Top-level composite

```text
House
├── Foundation / Socle
├── Wall System
├── Roof Structure
├── Roof Covering
├── Floor
├── Openings
├── Hearth
└── Weather Protection / Finish
```

## 15.4. Site-state Resources

Construction site state can be modeled by Resource transformation:

```text
BuildableSpace
    ↓ LayoutSite
MarkedSite
    ↓ ExcavateSoil
ExcavatedSite
    ↓ LayMasonry / foundation processes
Foundation
    ↓ ...
BuildingShell
    ↓ ...
RoofedBuilding
    ↓ ...
House
```

A separate fundamental `ProcessTarget` is unnecessary at current depth.

## 15.5. Foundation use in the house vertical slice

A house instance selects an appropriate foundation preset.

The preset resolves the geometric quantities required by the economy from the building instance parameters and construction tradition/technology.

The unified architecture does **not** define one canonical house size, one canonical foundation depth, or one canonical foundation PF.

Those values belong to content calibration or worked examples, not to the core model.


## 15.6. Reusable construction Process set

Current reusable set:

```text
LayoutSite
ExcavateSoil
GatherRubble
GatherEarthMaterial
FellTree
HarvestThatch
Transport
PrepareEarthMix
ShapeMudBrick
DryMaterial
CutAndShapeWood
SeasonWood
SortAndBundleThatch
PrepareMortarOrPlaster
LayMasonry
TimberJoinery
AssembleObject
ApplyThatch
CompactEarth
PlasterSurface
```

These are reusable ProcessDefinitions, not a closed taxonomy.

Missing technology-specific Processes are normal content extension.

Examples:

```text
FireCeramic
BurnLime
SawTimber
etc.
```

Adding them should not require a framework rewrite.

## 15.7. Small Projects, not universal Processes

Examples:

```text
BuildHearth
BuildDoor
BuildWall
BuildRoof
BuildHouse
```

are generally recipes/Projects over reusable Processes rather than fundamental new ProcessDefinitions.

## 15.8. House graph

Illustrative dependency structure:

```text
BuildableSpace
    ↓ LayoutSite
MarkedSite
    ↓ ExcavateSoil
ExcavatedSite ─────────────────────────────────────────┐
                                                      │
Stone Resource → GatherRubble → RubbleStone Good ─────┤
                                                      │
Earth/Clay Resource → Gather → Prepare → Shape → Dry ─┤
                                                      │
Forest Resource → FellTree → Logs → Shape/Season ─────┤
                                                      │
Thatch Resource → Harvest → Dry/Bundle ───────────────┤
                                                      │
Mortar ingredients → PrepareMortar ───────────────────┤
                                                      ↓
                                                Foundation
                                                      ↓
                                                   Walls
                                                      ↓
                                            Structural Timber
                                                      ↓
                                                Roof Frame
                                                      ↓
                                              Roof Covering
                                                      ↓
                                     Openings / Floor / Hearth
                                                      ↓
                                                   Finish
```

Branches may run in parallel.

---

# 16. Seed Goods for construction

This is seed content, not a closed taxonomy.

Raw/bulk:

```text
Raw Clay
Earth
Sand
Rubble Stone
Water
Log
Thatch / Reed
Firewood
```

Processed:

```text
Prepared Clay
Green Brick
Dry Brick
Fired Brick
Mortar / Plaster
Wooden Post
Wooden Beam
Plank
Prepared Thatch Bundle
```

Tools:

```text
Shovel
Pick
Axe
Adze
Saw
Mallet / Hammer
Trowel
Basket
Rope
```

Transport/equipment:

```text
Sledge
Cart
Wagon
```

The legacy GOODS tables from Roleplaying.xlsx are seed data for the future canonical Good registry.

Their distinctions between wood forms such as plank/beam/log/firewood should be preserved.

---

# 17. Construction calibration from GURPS

GURPS Low-Tech Companion 3 suggests that much low-tech construction effort lies in obtaining/preparing materials rather than final on-site assembly.

Assembly/construction share used as sanity-check targets:

```text
Hard Earth  10%
Rubble        5%
Thatch       30%
Wood         20%
Ashlar        1%
Brick         2%
Concrete      5%
```

These are **calibration checks**, not replacement formulas for extraction, preparation, transport and assembly.

Known wood-preparation throughput baselines:

```text
Raw Wood       64 lb/day
8" Wood Post   43 lb/day
4" Wood Post   20 lb/day
2" Plank       12 lb/day
1" Plank        6 lb/day
1/2" Plank      3 lb/day
```

Known excavation baseline for ordinary soil with metal tools:

```text
BL × 10 ft³/day
```

These baselines remain subject to Process Means/Conditions/skill normalization.

---

# 18. Vertical-slice calibration library

The following baselines are retained from v1 as process calibration/content.

They are not all complete v2 mass-flow recipes.

Where early v1 used a deliberately simplified mass conversion, v2 treats the number as throughput calibration only until all material outputs are represented.

## 18.1. Barley farming TL1/2

```text
Field preparation: 2.5 person-days / acre
Harvest:           6.0 person-days / acre
Reference harvest: 705 lb / acre
Harvest:seed:      2:1 .. 4:1
```

Prototype midpoint:

```text
seed ratio = 3:1
seed rate ≈ 235 lb/acre
```

Stages migrate to Process graph:

```text
PrepareField
→ Sow
→ Grow
→ Harvest
```

Growth reads:

```text
temperature
illumination
moisture
soil fertility
```

and separates `progress` from `condition`.

Under v2 conservation, biomass growth must ultimately receive modeled material mass from environmental inputs such as water/atmosphere at the chosen aggregation depth; the UI need not foreground those ambient flows.

## 18.2. Sheep / goat herding

Baseline:

```text
2 sheep/goats / acre
```

Sustainable annual reference per acre:

```text
13 lb meat
4 lb wool
2 lb cheese
1.5 lb leather
```

Labor-capacity baseline:

```text
Animal Handling × (4 - SM) animals
```

For sheep SM 0:

```text
AH-12 → 48 sheep
AH 12 + two dogs AH 8 → 112 sheep
```

These annual outputs are calibration targets.

A deeper biological model must explicitly account for feed/pasture resource use, reproduction, culling, lactation and material flows.

## 18.3. Net fishing

GURPS catch baseline:

```text
success:
    0.5 meal
    +0.5 meal per margin of success

two fishers + large net:
    ×3 result
```

At Fishing-12:

```text
expected ordinary catch ≈ 1.41 meals / work unit
pair + large net ≈ 4.24 meals
```

Prototype convention:

```text
1 roll ≈ 1 fishing workday
1 fish meal ≈ 1 lb edible fish
```

Catch is limited by current Resource stock and reduces it.

A simple first abundance factor:

```text
stock / capacity
```

may later be replaced by a better fisheries model.

## 18.4. Berry gathering

Typical environment:

```text
1 attempt/hour
success = 1 meal
critical success = 2 meals
fruit/root meal = 3–4 lb
```

Prototype midpoint:

```text
3.5 lb/meal
Skill-12 expected ≈ 0.759 meals/attempt
≈ 2.66 lb/hour
≈ 21.3 lb per 8-hour day
```

Efficiency declines with seasonal-stock depletion.

## 18.5. Butchering

```text
1 hour / 100 lb whole body
```

Edible meat:

```text
40% body weight
+5 percentage points per margin of success
cap 70%
```

Expected meat fraction approximately:

```text
Skill 10 ≈ 44.8%
Skill 12 ≈ 50.1%
Skill 14 ≈ 56.7%
```

The remainder is **not generic waste**.

v2 requires physically meaningful outputs as content permits:

```text
hide
bones
fat
organs
gut
blood
other residue
```

## 18.6. Grain grinding

Throughput:

```text
TL0 grinder        4–5 lb/hour
TL1 improved       6–7 lb/hour
TL2 rotary         15 lb/hour
```

Prototype TL1 midpoint:

```text
6.5 lb/hour
52 lb / 8-hour day
```

Grinding costs approximately:

```text
1 FP/hour
```

The old v1 simplification:

```text
grain input = flour output
```

is superseded as a material equation.

v2 requires:

```text
grain mass
=
flour
+ bran / other product
+ dust/residue if modeled
```

while preserving the throughput baseline.

## 18.7. Earthenware pottery

GURPS baselines:

```text
Raw Clay production   80 lb/day
Earthenware Pottery   43 lb/day
```

Clay settling:

```text
1–2 days
```

Drying:

```text
1–2 days
```

Primitive/open firing:

```text
~1 hour firing
several hours cooling
wood ≈ 4 × pottery weight
```

Improved kiln:

```text
wood ≈ 1 × pottery weight
```

v2 decomposition:

```text
RefineClay
→ FormWare
→ DryMaterial
→ FireCeramic
```

Drying should output evaporated water to the environment at the chosen aggregation level.

Firing may use:

```text
Dry Ware Good
Fuel Good
Air Resource

→ Fired Ware Good
+ Ash Good
+ Smoke/Gas Resource
```

with researched mass ratios.

## 18.8. Wooden ladder

9-foot ladder calibration:

```text
finished weight: 22.5 lb
active assembly labor: 13.5 person-hours
up to 6 workers may share active manufacturing time
```

Input uses approximately:

```text
22.5 lb of 1" planks
```

1" plank production baseline:

```text
6 lb/person-day
```

So preparation from suitable wood may dominate final assembly labor.

## 18.9. Small beer

Simple household baseline:

```text
1 lb grain / gallon
batch <= 4 gallons
~1 person-day active labor per batch
~1–2 weeks passive brewing/fermentation
```

Professional vessels:

```text
50–60 gallon batches
```

v2 keeps these as throughput/timing calibration.

A full material recipe must account for:

```text
grain
water
starter/culture where modeled
final beverage
spent grain/byproducts
evaporation/gas outputs where significant
```

under the conservation framework.

---

# 19. Simulation loop

A minimal v2 loop:

```text
1. Update climate/weather and EnvironmentState.

2. Update Resource regeneration/decay/capacity where relevant.

3. Determine available labor.

4. Resolve Project dependencies and eligible ProcessInstances.

5. Allocate labor and Means.

6. Check hard feasibility/capacity constraints.

7. Advance active Process progress from supplied labor.

8. Advance passive Processes from time and Conditions.

9. Apply maintenance and condition changes.

10. Resolve quantity models for completed/continuous flows.

11. Validate declared conservation dimensions.

12. Consume inputs and create outputs.

13. Apply Resource depletion/production at locations.

14. Update Good quantities/locations.

15. Propagate quality/condition where applicable.
```

Tick size remains implementation-dependent.

Daily ticks are acceptable for a prototype if Processes store enough continuous/progress state to support later refinement.

---

# 20. Emergent behavior expected from the model

The architecture is considered successful when the following appear without scenario-specific hacks:

```text
labor shortages
seasonal labor peaks
drought-driven crop stress
benefit of irrigation
overfishing and recovery
land-use conflicts
parallel passive production
transport bottlenecks
skill bottlenecks despite abundant helpers
resource depletion
pollution accumulation
mana depletion and regeneration
technology changing feasible transport
local specialization from resource geography
```

---

# 21. Explicit merge resolutions

This section records conflicts found while merging the v1 documents.

## 21.1. ProductionProcess vs Operations

Old:

```text
ProductionProcess
    contains Operation[]
```

Later:

```text
Process = minimal operation
Project = graph of Processes
```

**v2 resolution:** later model wins.

Old named chains such as `Barley Farming` or `Earthenware Pottery` are Process graphs/Projects or content bundles.

The useful operation modes remain as `execution_mode`.

## 21.2. ResourcePatch vs Resource

Old:

```text
ResourcePatch = natural exploitable patch
```

Later:

```text
Resource = any stationary producible/consumable local quantity/state
```

**v2 resolution:** `Resource` is fundamental.

`ResourcePatch` is a natural-resource specialization/preset.

## 21.3. ProductLot vs Good

Old:

```text
ProductLot = product + quantity + quality
```

Later:

```text
GoodDefinition = movable economic form
```

**v2 resolution:** GoodDefinition is canonical at definition level.

Runtime quantity/quality/location remains required, but final inventory container naming is deferred.

## 21.4. Transport of Resource

Old house text:

```text
same resource at destination
```

Later hard rule:

```text
Resource = stationary
Good = movable
```

**v2 resolution:** Transport does not move Resources.

Extraction/production creates a Good; Transport moves that Good.

## 21.5. ProcessTarget

A separate target entity was considered during the house use-case.

Construction site state was successfully represented by stationary Resources.

**v2 resolution:** no fundamental `ProcessTarget`.

If future use-cases require it, reconsider with evidence.

## 21.6. PF semantics

Intermediate interpretations mixed:

```text
surface factor
thickness
material fraction
```

Latest agreed invariant:

```text
dimensional geometry → preset/resolver
ReferenceVolume       → result of preset
PF                    → dimensionless occupancy 0..1
MaterialVolume        = ReferenceVolume × PF
```

**v2 resolution:** this is canonical.

## 21.7. PF = 1 for solids

Old shorthand:

```text
solid → PF = 1
```

was too broad.

**v2 resolution:** PF = 1 only if the selected ReferenceVolume itself is fully occupied.

A solid foundation strip can still have PF < 1 relative to a larger layer under the whole footprint.

## 21.8. Waste / reusable return arrays

Special arrays were considered and rejected.

**v2 resolution:**

```text
inputs[]
outputs[]
means[]
```

only.

Waste/reusable material are ordinary typed outputs.

## 21.9. Simplified mass conversions in vertical slice

Old v1 examples sometimes ignored material losses/byproducts for convenience.

They conflict with later conservation rules.

**v2 resolution:** retain their throughput/timing baselines, but do not treat simplified conversions as final material equations.

---

## 21.10. General architecture vs worked examples

Several v1 documents used one concrete house as a stress-test while the architecture was evolving.

**v2 resolution:**

```text
core document
    contains reusable entities, invariants, interfaces and resolver rules

content / worked example
    contains concrete dimensions, PF values, recipes and calculations
```

A worked example must never silently become a universal default.

For example, a particular house foundation may be used to validate:

```text
preset parameters
→ ReferenceVolume
→ PF
→ MaterialVolume
```

but its dimensions and PF remain properties of that content instance/preset calibration, not of the economy architecture itself.

---

# 22. Open items — intentionally not fixed in v2

The following remain unresolved content/calibration, not hidden assumptions:

```text
complete 21×21 height-difficulty matrix
exact terrain/tool/road modifier values
final height-index → meters curve
runtime inventory/ownership/reservation model
regional/dynamic price integration
universal packaging/container model
tool capability taxonomy
durability/wear
spoilage
complete quality propagation
exact PF preset library for structures
rubble/mortar ratio for foundation
brick clay → green → dry → fired mass ratios
lime/mortar recipes
historical lumber conversion yields
detailed biological mass flows
crop response parameter library
animal reproduction/lactation model
exact AtmosphericMana regeneration/diffusion law
simulation tick optimization
```

These should be added through content/presets/ProcessDefinitions wherever possible rather than by creating new core entity types.

---

# 23. Versioning policy

All economy documents use version in:

```text
front matter
filename
```

Filename format:

```text
<stable_document_name>_vMAJOR.MINOR.PATCH.md
```

SemVer:

```text
MAJOR
    incompatible fundamental model change

MINOR
    new mechanics / substantial rule

PATCH
    correction without architecture change
```

Do not overwrite old versions.

For a stable doc line:

```text
doc_id
version
supersedes
depends_on
change_type
breaking_changes when needed
```

For merge:

```text
1. Group by doc_id.
2. Read versions oldest → newest.
3. Apply changelog/breaking changes.
4. Check dependencies.
5. Never silently preserve a contradiction.
6. Resolve explicitly or list as unresolved.
```

This v2 document is a new consolidated `doc_id` and records its source lines under `merged_from`.

---

# 24. v2 architectural summary

The unified model can be compressed to:

```text
LOCATION / ENVIRONMENT
    │
    ├── stationary Resources
    │
    └── Conditions
           │
           ↓
Goods ───────┐
Resources ───┤
Labor ───────┼──→ ProcessDefinition / ProcessInstance
Means ───────┤
Conditions ──┘
                   │
                   ├── Goods
                   ├── Resources
                   └── state/progress changes expressed through typed outputs
                           │
                           ↓
                     Project graph
                           │
                           ↓
                 ManufacturedObject / infrastructure
```

Physical geometry:

```text
GeometryPreset(parameters)
→ ReferenceVolume

ReferenceVolume × PF
→ MaterialVolume

MaterialVolume × Density
→ MaterialMass
```

Material flow:

```text
sum input mass
=
sum output mass
```

Spatial rule:

```text
Resource = stationary
Good     = movable
```

Complex production:

```text
Process = minimal reusable operation
Project = graph of Processes
ManufacturedObject = recursive Composite
```

Labor:

```text
source throughput
× normalized GURPS skill expectation
```

Environment:

```text
weather changes physical conditions
Process/species respond to those conditions
```

The intended result is a system where new mechanics usually emerge by adding:

```text
new ResourceDefinition
new GoodDefinition
new Material
new ManufacturedObjectDefinition
new ProcessDefinition
new preset
new Project graph
```

rather than by adding a new branch to the engine.

---

# 25. Changelog

## 2.0.1 — 2026-09-11

- Removed the specific `6×8 m` house/foundation calculation from the canonical architecture.
- Explicitly separated reusable system rules from worked-example geometry and calibration data.
- Clarified that foundation depth, PF and other concrete geometric values belong to a preset/content instance, not to the universal economy model.
- Added a merge-resolution rule preventing worked examples from silently becoming global defaults.

## 2.0.0 — 2026-09-11

Major consolidation of all v1 economy documents.

- Merged production-process architecture, vertical slice, Project/Composite/Skill model and all house-process revisions through 1.6.1.
- Replaced nested ProductionProcess/Operation architecture with minimal Process + Project graph.
- Unified natural ResourcePatch into general stationary Resource semantics.
- Established Good as the canonical movable economic form.
- Preserved Material and ManufacturedObject as separate physical roles.
- Fixed Transport to move Goods rather than Resources.
- Consolidated PF/preset semantics while separating core rules from worked-example geometry.
- Preserved GURPS deterministic skill normalization.
- Preserved transport feasibility, handling slots and directed terrain difficulty.
- Added strict material-conservation interpretation across legacy vertical-slice baselines.
- Integrated environmental Air/Smoke and Atmospheric Mana into the Resource model.
- Explicitly documented superseded concepts and unresolved calibration items.
