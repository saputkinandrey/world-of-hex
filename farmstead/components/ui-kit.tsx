import { format } from "./format";
import {
    useEffect,
    useId,
    useRef,
    useState,
    type ButtonHTMLAttributes,
    type ReactNode,
} from "react";
import type { FarmsteadScenario } from "../src/scenario-types";
import type {
    FarmsteadCommand,
    FarmsteadState,
    WeekReport,
} from "../src/simulation";
export interface GameViewProps {
    commandError?: Error | null;
    scenario: FarmsteadScenario;
    state: FarmsteadState;
    forecast: WeekReport;
    onCommand: (command: FarmsteadCommand) => void;
}
interface IconProps {
    id: number;
    className?: string;
}
export function KitIcon({ id, className = "" }: IconProps) {
    return (
        <img
            className={`kit-icon ${className}`}
            src={`/ui-kit/icon/${id}.png`}
            alt=""
            draggable={false}
        />
    );
}
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    icon?: number;
    primary?: boolean;
}
export function KitButton({
    children,
    icon,
    primary = false,
    className = "",
    ...props
}: ButtonProps) {
    return (
        <button
            type="button"
            className={`kit-button ${primary ? "primary" : ""} ${className}`}
            {...props}
        >
            {icon && <KitIcon id={icon} />}
            {children}
        </button>
    );
}
interface CardProps {
    children: ReactNode;
    className?: string;
}
export function Paper({ children, className = "" }: CardProps) {
    return <div className={`kit-paper ${className}`}>{children}</div>;
}
interface MeterProps {
    value: number;
    max: number;
    label: string;
}
export function Meter({ value, max, label }: MeterProps) {
    return (
        <div
            className="kit-meter"
            role="progressbar"
            aria-label={label}
            aria-valuenow={value}
            aria-valuemin={0}
            aria-valuemax={max}
        >
            <i
                style={{
                    width: `${max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0}%`,
                }}
            />
        </div>
    );
}
export function usePages<T>(items: readonly T[], size: number) {
    if (!Number.isInteger(size) || size < 1)
        throw new Error("Page size must be a positive integer.");
    const pagination = usePagination(Math.ceil(items.length / size));
    return {
        ...pagination,
        rows: items.slice(pagination.page * size, (pagination.page + 1) * size),
    };
}
interface PaginationBounds {
    page: number;
    count: number;
}
function paginationBounds(index: number, pageCount: number): PaginationBounds {
    if (!Number.isInteger(pageCount) || pageCount < 0)
        throw new Error("Page count must be a non-negative integer.");
    if (!Number.isInteger(index))
        throw new Error("Page index must be an integer.");
    const count = Math.max(1, pageCount);
    const page = Math.max(0, Math.min(index, count - 1));
    return { page, count };
}
export function usePagination(pageCount: number): PageControlsProps {
    const [index, setIndex] = useState(0);
    const { page, count } = paginationBounds(index, pageCount);
    if (index !== page) setIndex(page);
    return {
        page,
        count,
        setPage: (next) => {
            setIndex(paginationBounds(next, count).page);
        },
    };
}
export interface PageControlsProps {
    page: number;
    count: number;
    setPage: (page: number) => void;
}
export function PageControls({
    page: index,
    count: pageCount,
    setPage,
}: PageControlsProps) {
    const { page, count } = paginationBounds(index, pageCount);
    return (
        <div className="kit-pagination">
            <KitButton
                icon={54}
                aria-label="Предыдущая страница"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
            />
            <span>
                {page + 1} / {count}
            </span>
            <KitButton
                icon={84}
                aria-label="Следующая страница"
                disabled={page + 1 >= count}
                onClick={() => setPage(page + 1)}
            />
        </div>
    );
}
interface TabsProps {
    values: readonly string[];
    selected: string;
    onSelect: (value: string) => void;
}
export function LocalTabs({ values, selected, onSelect }: TabsProps) {
    return (
        <div className="kit-local-tabs" role="tablist">
            {values.map((value) => (
                <KitButton
                    key={value}
                    role="tab"
                    aria-selected={selected === value}
                    primary={selected === value}
                    onClick={() => onSelect(value)}
                >
                    {value}
                </KitButton>
            ))}
        </div>
    );
}
interface DialogProps {
    title: string;
    children: ReactNode;
    onClose: () => void;
}
export function KitDialog({ title, children, onClose }: DialogProps) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        ref.current?.showModal();
    }, []);
    return (
        <dialog
            ref={ref}
            className="kit-dialog kit-frame"
            aria-label={title}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
        >
            <div className="kit-dialog-heading">
                <h2>{title}</h2>
                <KitButton
                    icon={76}
                    aria-label="Закрыть карточку"
                    onClick={onClose}
                />
            </div>
            {children}
        </dialog>
    );
}
export function Empty({ children }: CardProps) {
    return (
        <div className="kit-empty">
            <KitIcon id={47} />
            <p>{children}</p>
        </div>
    );
}

export function useListCapacity(): number {
    const [capacity, setCapacity] = useState(2);
    useEffect(() => {
        const query = window.matchMedia("(min-height: 1000px)");
        const update = () => setCapacity(query.matches ? 3 : 2);
        update();
        query.addEventListener("change", update);
        return () => query.removeEventListener("change", update);
    }, []);
    return capacity;
}

interface AmountSliderProps {
    labelAddon?: ReactNode;
    label: string;
    value: number;
    max: number;
    unit: string;
    step: number;
    describeValue?: (value: number) => string;
    onChange: (value: number) => void;
    onExpand?: () => void;
    allowAll?: boolean;
}
export function AmountSlider({
    labelAddon,
    label,
    value,
    max,
    unit,
    step,
    describeValue = (quantity) => `${format(quantity)} ${unit}`,
    onChange,
    onExpand,
    allowAll = false,
}: AmountSliderProps) {
    const id = useId();
    const change = (next: number) => onChange(Math.max(0, Math.min(max, next)));
    return (
        <div className="kit-amount-control">
            <div className="row-between">
                <div className="kit-amount-label">
                    <label htmlFor={id}>{label}</label>
                    {labelAddon}
                </div>
                <output htmlFor={id}>{describeValue(value)}</output>
            </div>
            <div className="kit-slider-row">
                <KitButton
                    icon={81}
                    aria-label={`Уменьшить: ${label}`}
                    disabled={value <= 0}
                    onClick={() => change(value - step)}
                />
                <input
                    id={id}
                    type="range"
                    min="0"
                    max={max}
                    step="any"
                    value={value}
                    aria-label={label}
                    aria-valuetext={describeValue(value)}
                    disabled={max <= 0}
                    onChange={(event) => {
                        const selected = Number(event.target.value);
                        change(
                            selected >= max
                                ? max
                                : Math.round(selected / step) * step,
                        );
                    }}
                />
                <KitButton
                    icon={77}
                    aria-label={`Увеличить: ${label}`}
                    disabled={value >= max}
                    onClick={() => change(value + step)}
                />
            </div>
            <div className="kit-slider-scale">
                <span>0 {unit}</span>
                {onExpand && (
                    <KitButton
                        icon={18}
                        aria-label="Увеличить диапазон резервации"
                        onClick={onExpand}
                    >
                        Диапазон ×10
                    </KitButton>
                )}
                {allowAll && (
                    <KitButton
                        aria-label="Перенести весь доступный запас"
                        onClick={() => change(max)}
                        disabled={max <= 0}
                    >
                        Всё
                    </KitButton>
                )}
                <span>{describeValue(max)}</span>
            </div>
        </div>
    );
}
