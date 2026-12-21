export const DEFICIT_DISPLAY_TOLERANCE = 0.000001;
const numberFormat = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 1,
});
export const format = (value: number): string =>
    numberFormat.format(stableDisplayNumber(value));
const smallMassFormat = new Intl.NumberFormat("ru-RU", {
    maximumSignificantDigits: 3,
});
export const formatMass = (kilograms: number): string =>
    kilograms > 0 && kilograms < 1
        ? smallMassFormat.format(stableDisplayNumber(kilograms))
        : format(kilograms);

const personDaysFormat = new Intl.NumberFormat("ru-RU", {
    maximumFractionDigits: 2,
});
export const formatPersonDays = (value: number): string =>
    personDaysFormat.format(stableDisplayNumber(value));

// Presentation only: remove binary arithmetic noise before decimal tie rounding.
const stableDisplayNumber = (value: number): number =>
    Number(value.toPrecision(12));
