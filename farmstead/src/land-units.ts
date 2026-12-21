import { SQUARE_METERS_PER_HECTARE } from "@wohex/domain-data/economy";

// Prototype convention chosen by the user: production acres occupy 4000 m2.
export const SQUARE_METERS_PER_ACRE = 4000;
export const HECTARES_PER_ACRE =
    SQUARE_METERS_PER_ACRE / SQUARE_METERS_PER_HECTARE;
