// Shared units of the existing World of Hex simulation calendar.
export const TICKS_PER_SECOND = 1;
export const SECONDS_PER_MINUTE = 20;
export const MINUTES_PER_HOUR = 20;
export const HOURS_PER_DAY = 24;
export const DAYS_PER_WEEK = 5;
export const WEEKS_PER_MONTH = 3;
export const MONTHS_PER_YEAR = 6;
export const SECONDS_PER_HOUR = SECONDS_PER_MINUTE * MINUTES_PER_HOUR;
export const SECONDS_PER_DAY = SECONDS_PER_HOUR * HOURS_PER_DAY;
export const SECONDS_PER_WEEK = SECONDS_PER_DAY * DAYS_PER_WEEK;
export const SECONDS_PER_MONTH = SECONDS_PER_WEEK * WEEKS_PER_MONTH;
export const SECONDS_PER_YEAR = SECONDS_PER_MONTH * MONTHS_PER_YEAR;
