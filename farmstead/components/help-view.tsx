import {
    memo,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type MouseEvent,
} from "react";
import type { FarmsteadScenario } from "../src/scenario-types";
import {
    helpValueNames,
    selectHelpValues,
    sameHelpValues,
    resolveHelpArticle,
    type HelpArticle,
    type HelpValues,
} from "./help-content";
import { MeasuredList, type MeasuredListNavigation } from "./measured-list";
import { HelpPassage, parseHelpMarkdown } from "./help-markdown";
import { Paper } from "./ui-kit";

interface HelpViewProps {
    scenario: FarmsteadScenario;
    helpArticles: readonly HelpArticle[];
}
export function HelpView({ scenario, helpArticles }: HelpViewProps) {
    const [selected, setSelected] = useState("start");
    const article = helpArticles.find((entry) => entry.id === selected)!;
    const names = useMemo(() => helpValueNames(article), [article]);
    const values = selectHelpValues(names, scenario);
    return (
        <>
            <label className="help-navigation">
                Раздел
                <select
                    aria-label="Раздел справки"
                    value={selected}
                    onChange={(event) => setSelected(event.target.value)}
                >
                    {helpArticles.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                            {entry.title}
                        </option>
                    ))}
                </select>
            </label>
            <HelpArticleBody key={selected} article={article} values={values} />
        </>
    );
}

interface HelpArticleBodyProps {
    article: HelpArticle;
    values: HelpValues;
}
const HelpArticleBody = memo(
    function HelpArticleBody({ article, values }: HelpArticleBodyProps) {
        const markdown = useMemo(
            () => resolveHelpArticle(article, values),
            [article, values],
        );
        const blocks = useMemo(() => parseHelpMarkdown(markdown), [markdown]);
        const navigation = useRef<MeasuredListNavigation>(null);
        const document = useRef<HTMLDivElement>(null);
        const [anchor, setAnchor] = useState<string | null>(null);
        useLayoutEffect(() => {
            if (anchor === null) return;
            const target = document.current?.querySelector<HTMLElement>(
                `.help-pages > .kit-list [id="${CSS.escape(anchor)}"]`,
            );
            if (target) {
                target.tabIndex = -1;
                target.focus({ preventScroll: true });
            }
            setAnchor(null);
        }, [anchor]);
        const followAnchor = (event: MouseEvent<HTMLDivElement>) => {
            const link =
                event.target instanceof Element
                    ? event.target.closest<HTMLAnchorElement>('a[href^="#"]')
                    : null;
            if (!link) return;
            const id = link.getAttribute("href")!.slice(1);
            const index = blocks.findIndex((block) =>
                block.anchorIds.includes(id),
            );
            if (index < 0) return;
            event.preventDefault();
            navigation.current!.revealItem(index);
            setAnchor(id);
        };
        return (
            <Paper className="help-reading-surface">
                <div
                    className="help-document"
                    ref={document}
                    onClickCapture={followAnchor}
                >
                    <MeasuredList
                        items={blocks}
                        navigationRef={navigation}
                        empty="Статья пуста."
                        className="help-pages"
                        renderItem={(block) => (
                            <HelpPassage key={block.id} block={block} />
                        )}
                    />
                </div>
            </Paper>
        );
    },
    (before, after) =>
        before.article === after.article &&
        sameHelpValues(before.values, after.values),
);
