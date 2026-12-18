export function pageContainingItem(
    pages: readonly (readonly number[])[],
    index: number,
): number {
    const page = pages.findIndex((items) => items.includes(index));
    if (page < 0) throw new Error("Unknown measured-list item: " + index);
    return page;
}
