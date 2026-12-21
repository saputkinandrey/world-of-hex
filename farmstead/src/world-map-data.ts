export interface MapPoint {
    x: number;
    y: number;
}
export interface WorldTarget extends MapPoint {
    id: string;
    name: string;
}
export const worldTargets: WorldTarget[] = [
    { id: "north", name: "Северная долина", x: 2819, y: 2106 },
    { id: "west", name: "Западная долина", x: 2606, y: 2347 },
    { id: "east", name: "Восточный берег", x: 2797, y: 2396 },
    { id: "ridge", name: "За хребтом", x: 2381, y: 2501 },
    { id: "south", name: "Южная долина", x: 2731, y: 2541 },
    { id: "cape", name: "Юго-западный мыс", x: 2568, y: 2598 },
];
// Prototype calibration, DEC-CAR-014: ordinary destinations about one day.
// All coordinates are original necropolis.png pixels, never viewport pixels.
export const WORLD_METERS_PER_PIXEL = 75;
export const worldCity: MapPoint = { x: 2695, y: 2399 };
