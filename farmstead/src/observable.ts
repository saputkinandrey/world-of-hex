type Listener = () => void;
export interface Observable<T> {
    getSnapshot(): T;
    subscribe(listener: Listener): () => void;
}
// Reading and subscribing never execute a calculation. Values are published by
// their owner; derived values update only when a dependency actually changes.
export class ObservableValue<T> implements Observable<T> {
    private readonly listeners = new Set<Listener>();
    constructor(private value: T) {}
    readonly getSnapshot = (): T => this.value;
    readonly subscribe = (listener: Listener): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };
    set(value: T): void {
        if (Object.is(this.value, value)) return;
        this.value = value;
        for (const listener of this.listeners) listener();
    }
}
export function derivedValue<T>(
    dependencies: readonly Observable<unknown>[],
    calculate: () => T,
): Observable<T> {
    const result = new ObservableValue(calculate());
    for (const dependency of dependencies)
        dependency.subscribe(() => result.set(calculate()));
    return result;
}
export function sameDependencies(
    before: readonly unknown[],
    after: readonly unknown[],
): boolean {
    return (
        before.length === after.length &&
        before.every((value, index) => Object.is(value, after[index]))
    );
}
