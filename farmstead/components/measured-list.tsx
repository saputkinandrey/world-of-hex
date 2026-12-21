import { pageContainingItem } from "./list-page";
import {
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
    type Ref,
} from "react";
import { Empty, PageControls, usePagination } from "./ui-kit";
interface MeasuredListProps<T> {
    initialItemIndex?: number;
    items: readonly T[];
    renderItem: (item: T) => ReactNode;
    empty: ReactNode;
    className?: string;
    navigationRef?: Ref<MeasuredListNavigation>;
}
export interface MeasuredListNavigation {
    revealItem: (index: number) => void;
}
interface MeasuredLayout {
    height: number;
    rowHeights: number[];
    gap: number;
    footerHeight: number;
    footerGap: number;
}

function pageRanges(layout: MeasuredLayout, count: number): number[][] {
    if (!count) return [[]];
    if (layout.height <= 0 || layout.rowHeights.length !== count)
        return [Array.from({ length: count }, (_, index) => index)];
    const available = layout.height - layout.footerHeight - layout.footerGap;
    const pages: number[][] = [];
    let page: number[] = [];
    let used = 0;
    layout.rowHeights.forEach((height, index) => {
        const addition = height + (page.length ? layout.gap : 0);
        if (page.length && used + addition > available) {
            pages.push(page);
            page = [];
            used = 0;
        }
        used += height + (page.length ? layout.gap : 0);
        page.push(index);
    });
    if (page.length) pages.push(page);
    return pages;
}

export function MeasuredList<T>({
    items: entries,
    renderItem: choice,
    empty,
    className = "",
    navigationRef,
    initialItemIndex,
}: MeasuredListProps<T>) {
    const initialItemRevealed = useRef(false);
    const viewport = useRef<HTMLDivElement>(null);
    const measuredRows = useRef<HTMLDivElement>(null);
    const measuredFooter = useRef<HTMLDivElement>(null);
    const measurement = useRef<HTMLDivElement>(null);
    const [layout, setLayout] = useState<MeasuredLayout>({
        height: 0,
        rowHeights: [],
        gap: 0,
        footerHeight: 0,
        footerGap: 0,
    });

    useLayoutEffect(() => {
        measurement.current!.inert = true;
        const measure = () => {
            // Hidden layout copies are not document anchors. Keep IDs unique
            // in the visible document instead of duplicating interactive targets.
            for (const element of measurement.current!.querySelectorAll("[id]"))
                element.removeAttribute("id");
            const next: MeasuredLayout = {
                height: viewport.current!.clientHeight,
                rowHeights: Array.from(
                    measuredRows.current!.children,
                    (row) => row.getBoundingClientRect().height,
                ),
                gap:
                    parseFloat(
                        getComputedStyle(measuredRows.current!).rowGap,
                    ) || 0,
                footerHeight:
                    measuredFooter.current!.getBoundingClientRect().height,
                footerGap:
                    parseFloat(getComputedStyle(viewport.current!).rowGap) || 0,
            };
            setLayout((before) =>
                before.height === next.height &&
                before.gap === next.gap &&
                before.footerHeight === next.footerHeight &&
                before.footerGap === next.footerGap &&
                before.rowHeights.length === next.rowHeights.length &&
                before.rowHeights.every(
                    (height, index) => height === next.rowHeights[index],
                )
                    ? before
                    : next,
            );
        };
        const observer = new ResizeObserver(measure);
        observer.observe(viewport.current!);
        observer.observe(measuredRows.current!);
        observer.observe(measuredFooter.current!);
        measure();
        return () => observer.disconnect();
    }, [entries]);

    const pages = pageRanges(layout, entries.length);
    const pagination = usePagination(pages.length);
    useImperativeHandle(navigationRef, () => ({
        revealItem(index) {
            pagination.setPage(pageContainingItem(pages, index));
        },
    }));
    // Initial navigation waits for real page geometry and runs once. Resizing,
    // data refreshes and manual paging do not keep pulling the reader back.
    useLayoutEffect(() => {
        if (
            initialItemRevealed.current ||
            initialItemIndex === undefined ||
            layout.height <= 0 ||
            layout.rowHeights.length !== entries.length
        )
            return;
        pagination.setPage(pageContainingItem(pages, initialItemIndex));
        initialItemRevealed.current = true;
    }, [initialItemIndex, layout, entries.length, pages, pagination.setPage]);
    return (
        <div className={`measured-list ${className}`} ref={viewport}>
            <div className="kit-list">
                {entries.length ? (
                    pages[pagination.page].map((index) =>
                        choice(entries[index]),
                    )
                ) : (
                    <Empty>{empty}</Empty>
                )}
            </div>
            <PageControls {...pagination} />
            <div
                className="catalogue-measurement"
                ref={measurement}
                aria-hidden="true"
            >
                <div className="kit-list" ref={measuredRows}>
                    {entries.map(choice)}
                </div>
                <div ref={measuredFooter}>
                    <PageControls {...pagination} />
                </div>
            </div>
        </div>
    );
}
