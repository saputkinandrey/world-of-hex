export const MINA_KG = 0.5;
export const TALENT_KG = 60 * MINA_KG;
export const MEDIMNOS_LITRES = 48;
export const METRETES_LITRES = 36;

// Nutrition profiles express water in portions of 100 ml.
export const WATER_NUTRITION_UNIT_LITRES = 0.1;

// User-approved minimum physical grain portion: one quarter choinix.
export const GRAIN_QUANTUM_CHOINIKES = 0.25;
export const GRAIN_QUANTUM_KG =
    (GRAIN_QUANTUM_CHOINIKES * TALENT_KG) / MEDIMNOS_LITRES;
