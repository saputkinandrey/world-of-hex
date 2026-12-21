import { DAYS_PER_WEEK } from "@wohex/domain-data/economy";
import { currentYear, currentWeekOfYear } from "../src/agriculture";

export function calendarWeekLabel(absoluteWeek: number): string {
    if (!Number.isInteger(absoluteWeek) || absoluteWeek < 1)
        throw new Error("Calendar week must be a positive integer.");
    const elapsedDays = (absoluteWeek - 1) * DAYS_PER_WEEK;
    return `год ${currentYear(elapsedDays)}, неделя ${currentWeekOfYear(elapsedDays)}`;
}

interface ReportPeriod {
    week: number;
    fromDay: number;
    toDay: number;
}
export function reportPeriodLabel(report: ReportPeriod): string {
    return `${calendarWeekLabel(report.week)} · ${report.toDay - report.fromDay + 1} дней`;
}
