import { memo, Fragment, type ReactNode } from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { toJsxRuntime, type Components } from "hast-util-to-jsx-runtime";
import { unified } from "unified";
import type { Root, RootContent, Element } from "hast";

export interface HelpBlock {
    id: string;
    content: ReactNode;
    anchorIds: readonly string[];
}

// remark-rehype already namespaces footnote IDs and references together.
const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeSanitize, { ...defaultSchema, clobberPrefix: "" });
const components: Partial<Components> = {
    a(props) {
        const external = /^https?:\/\//.test(props.href ?? "");
        return (
            <a
                {...props}
                target={external ? "_blank" : undefined}
                rel={external ? "noreferrer" : undefined}
            />
        );
    },
    h1: "h2",
    h2: "h3",
    h3: "h4",
    h4: "h5",
    h5: "h6",
};
const isHeading = (node: RootContent): node is Element =>
    node.type === "element" && /^h[1-6]$/.test(node.tagName);
const isTag = (node: RootContent | undefined, tag: string): boolean =>
    node?.type === "element" && node.tagName === tag;
function anchorIds(nodes: readonly RootContent[]): string[] {
    return nodes.flatMap((node) =>
        node.type === "element"
            ? [
                  ...(typeof node.properties.id === "string"
                      ? [node.properties.id]
                      : []),
                  ...anchorIds(node.children),
              ]
            : [],
    );
}

// Resolve references and footnotes once for the complete document. Pagination
// only groups the resulting HTML nodes; it never interprets fragments again.
export function parseHelpMarkdown(markdown: string): HelpBlock[] {
    const source = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
    const tree: Root = processor.runSync(processor.parse(source));
    const groups: RootContent[][] = [];
    let headings: RootContent[] = [];
    for (const node of tree.children) {
        if (node.type === "text" && !node.value.trim()) continue;
        if (isHeading(node)) {
            headings.push(node);
            continue;
        }
        const previous = groups.at(-1);
        if (
            isTag(node, "table") &&
            !headings.length &&
            isTag(previous?.at(-1), "p")
        )
            previous!.push(node);
        else groups.push([...headings, node]);
        headings = [];
    }
    if (headings.length) groups.push(headings);
    return groups.map((nodes, index) => ({
        id: `block-${index}`,
        anchorIds: anchorIds(nodes),
        content: toJsxRuntime(
            { type: "root", children: nodes },
            { Fragment, jsx, jsxs, components },
        ),
    }));
}
interface HelpBlockProps {
    block: HelpBlock;
}
export const HelpPassage = memo(function HelpPassage({
    block,
}: HelpBlockProps) {
    return <section className="help-passage">{block.content}</section>;
});
