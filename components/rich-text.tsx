import type { GetVariantProps } from "@acdh-oeaw/style-variants";
import type { JSONContent } from "@tiptap/core";
import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import cn from "clsx/lite";
import { useLocale, useExtracted as useTranslations } from "next-intl";
import NextLink from "next/link";
import { Fragment, type ReactNode, useId } from "react";

import { ApiImage } from "#/components/image.tsx";
import { LinkButton, type buttonStyles } from "#/components/ui/button.tsx";
import { highlightCode } from "#/lib/code-highlighting.ts";
import { type IntlLocale, isValidLocale } from "#/lib/i18n/locales.ts";
import type { ImageAsset } from "#/lib/images/variants.ts";
import { localizeHref } from "#/lib/navigation/convert.ts";
import { createRichTextExtensions } from "#/lib/rich-text-extensions.ts";
import {
	type DiagramStructure,
	collectFootnotes,
	identifyHeadings,
	isEmptyRichTextDocument,
	numberFootnotes,
	parseDiagramStructure,
} from "#/lib/rich-text.ts";

type ButtonVariant = NonNullable<GetVariantProps<typeof buttonStyles>["variant"]>;

/** The variants the cms offers for an inline button. */
const richTextButtonVariants = new Set<ButtonVariant>(["primary", "secondary", "outline"]);

function asButtonVariant(value: unknown): ButtonVariant {
	return richTextButtonVariants.has(value as ButtonVariant) ? (value as ButtonVariant) : "primary";
}

const extensions = createRichTextExtensions();

const listFormatter = new Intl.ListFormat("en", { style: "long", type: "conjunction" });

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object";
}

/** `null` for a kind the api left unresolved. */
function formatPlaceholderValue(attrs: Record<string, unknown> | null | undefined): string | null {
	const value = attrs?.value;

	if (typeof value === "number") {
		return String(value);
	}

	if (Array.isArray(value)) {
		const names = value
			.map((item) => (isRecord(item) && typeof item.name === "string" ? item.name : null))
			.filter((name): name is string => name != null);

		return listFormatter.format(names);
	}

	return null;
}

/**
 * A link whose target the api could not resolve has no `href`, and renders as plain text. Entity links resolve to
 * locale-less paths, in the locale named by `entity.locale`, which is the default locale for a target without a
 * translation in the requested one. Without `entity.locale`, the path is in the current locale.
 */
function LinkMark(
	props: Readonly<{
		mark: { attrs?: Record<string, unknown> | null };
		children?: ReactNode | Array<ReactNode>;
	}>,
): ReactNode {
	const href = props.mark.attrs?.href;
	const entity = props.mark.attrs?.entity;

	const currentLocale = useLocale();

	if (typeof href !== "string" || href === "") {
		return props.children ?? null;
	}

	if (href.startsWith("/") && !href.startsWith("//")) {
		const locale = isRecord(entity) && isValidLocale(entity.locale) ? entity.locale : currentLocale;

		return <NextLink href={localizeHref(href, locale)}>{props.children}</NextLink>;
	}

	return <a href={href}>{props.children}</a>;
}

const markMapping = { link: LinkMark };

/**
 * Renders a node or mark type the schema does not declare as its content alone. Without it, `Node.fromJSON` throws on
 * the first type the cms adds before this renderer knows it, and the whole field fails to render. To render such a type
 * properly, declare it in `createRichTextExtensions` and map it in `nodeMapping` or `markMapping`.
 */
function renderUnhandled(props: Readonly<{ children?: ReactNode | Array<ReactNode> }>): ReactNode {
	return props.children ?? null;
}

/** Renders a `{ doc > paragraph }` value (a footnote's note, a caption) without the paragraph. */
function renderInlineRichText(content: unknown): ReactNode {
	if (isEmptyRichTextDocument(content as JSONContent | null | undefined)) {
		return null;
	}

	return renderToReactElement({
		content: content as JSONContent,
		extensions,
		options: {
			markMapping,
			unhandledMark: renderUnhandled,
			unhandledNode: renderUnhandled,
			nodeMapping: {
				// oxlint-disable-next-line typescript/no-use-before-define -- Only read at render time, after the module has loaded.
				...nodeMapping,
				paragraph: (paragraphProps: Readonly<{ children?: ReactNode | Array<ReactNode> }>) =>
					paragraphProps.children ?? null,
			},
		},
	});
}

/** `number` is attached by {@link numberFootnotes}. Ids and roles follow Pandoc's footnote markup. */
function FootnoteNode(props: Readonly<{ node: { attrs?: Record<string, unknown> | null } }>): ReactNode {
	const number = props.node.attrs?.number;

	const t = useTranslations();

	if (typeof number !== "number") {
		return null;
	}

	return (
		<sup>
			<a
				aria-label={t("Footnote {number}", { number: String(number) })}
				className="no-underline hover:underline"
				href={`#fn${String(number)}`}
				id={`fnref${String(number)}`}
				role="doc-noteref"
			>
				{number}
			</a>
		</sup>
	);
}

function renderPlaceholderValueNode(props: Readonly<{ node: { attrs?: Record<string, unknown> | null } }>): ReactNode {
	const attrs = props.node.attrs ?? null;
	const resolved = formatPlaceholderValue(attrs);

	if (resolved != null) {
		return resolved;
	}

	const label = attrs?.label;
	const kind = attrs?.kind;

	return typeof label === "string" ? label : typeof kind === "string" ? kind : null;
}

/** With the anchor {@link identifyHeadings} derived, which the stock `renderHTML` would drop. */
function renderHeadingNode(
	props: Readonly<{
		node: { attrs?: Record<string, unknown> | null };
		children?: ReactNode | Array<ReactNode>;
	}>,
): ReactNode {
	const attrs = props.node.attrs ?? null;
	const level = typeof attrs?.level === "number" ? Math.min(Math.max(attrs.level, 2), 4) : 2;
	const id = typeof attrs?.id === "string" && attrs.id !== "" ? attrs.id : undefined;

	const Element = `h${String(level)}` as "h2" | "h3" | "h4";
	// A qr code points to this anchor on the old website.
	return <Element id={id === "events-2024-and-2025" ? "events-2024--2025" : id}>{props.children}</Element>;
}

function renderLeadInNode(props: Readonly<{ children?: ReactNode | Array<ReactNode> }>): ReactNode {
	return <p className="lead-in">{props.children}</p>;
}

/**
 * A button whose target the api could not resolve has no `href`, and renders nothing. Entity links resolve to
 * locale-less paths, in the locale named by `entity.locale`, which is the default locale for a target without a
 * translation in the requested one. Without `entity.locale`, the path is in the current locale.
 */
function ButtonLinkNode(props: Readonly<{ node: { attrs?: Record<string, unknown> | null } }>): ReactNode {
	const attrs = props.node.attrs ?? null;
	const href = attrs?.href;
	const label = attrs?.label;
	const entity = attrs?.entity;

	const currentLocale = useLocale();

	if (typeof href !== "string" || href === "" || typeof label !== "string" || label === "") {
		return null;
	}

	const locale = isRecord(entity) && isValidLocale(entity.locale) ? entity.locale : currentLocale;

	return (
		/**
		 * Overrides the button's `*:inline-full`, which would stretch it across the line, and the underline which the
		 * typography plugin gives every link in `prose`.
		 */
		<LinkButton
			className="inline-flex no-underline [&>span]:inline-auto"
			href={localizeHref(href, locale)}
			variant={asButtonVariant(attrs?.variant)}
		>
			{label}
		</LinkButton>
	);
}

/** The caption is rich text, which the stock `renderHTML` can't render. */
function renderTableNode(
	props: Readonly<{
		node: { attrs?: Record<string, unknown> | null };
		children?: ReactNode | Array<ReactNode>;
	}>,
): ReactNode {
	const renderedCaption = renderInlineRichText(props.node.attrs?.caption);

	return (
		<table>
			{renderedCaption != null ? <caption>{renderedCaption}</caption> : null}
			<tbody>{props.children}</tbody>
		</table>
	);
}

interface QuoteAuthor {
	name: string;
	/** Root-relative and locale-less. Always null for persons today, since the website has no person pages. */
	href: string | null;
	locale: IntlLocale | null;
	image: ImageAsset | null;
}

function toImageAsset(value: unknown): ImageAsset | null {
	if (!isRecord(value) || typeof value.srcUrl !== "string" || typeof value.mimeType !== "string") {
		return null;
	}

	return value as unknown as ImageAsset;
}

/** The api drops malformed entries, but the attribute is untyped, so this drops anything without a name. */
function toQuoteAuthors(value: unknown): Array<QuoteAuthor> {
	if (!Array.isArray(value)) {
		return [];
	}

	return value.flatMap((author: unknown): Array<QuoteAuthor> => {
		if (!isRecord(author) || typeof author.name !== "string" || author.name === "") {
			return [];
		}

		const entity = isRecord(author.entity) ? author.entity : null;
		const href = typeof entity?.href === "string" && entity.href !== "" ? entity.href : null;

		return [
			{
				name: author.name,
				href,
				locale: isValidLocale(entity?.locale) ? entity.locale : null,
				image: toImageAsset(author.image),
			},
		];
	});
}

/**
 * A quotation with a byline read from `attrs`: the authors' names, their portraits, and a description (e.g. a role).
 * Without authors or description, it renders as a plain quotation.
 */
function QuoteBlockNode(
	props: Readonly<{
		node: { attrs?: Record<string, unknown> | null };
		children?: ReactNode | Array<ReactNode>;
	}>,
): ReactNode {
	const attrs = props.node.attrs ?? null;
	const authors = toQuoteAuthors(attrs?.authors);
	const description = renderInlineRichText(attrs?.description);

	const currentLocale = useLocale();

	const portraits = authors.filter((author): author is QuoteAuthor & { image: ImageAsset } => author.image != null);

	/** Splits the formatted list, so each name can carry its own link. */
	const parts = new Intl.ListFormat(currentLocale, { style: "long", type: "conjunction" }).formatToParts(
		authors.map((author) => author.name),
	);
	const names = parts.map((part, index) => {
		if (part.type === "literal") {
			// oxlint-disable-next-line react/no-array-index-key -- Static, server-rendered parts.
			return <Fragment key={index}>{part.value}</Fragment>;
		}

		const author = authors[parts.slice(0, index).filter((previous) => previous.type === "element").length];

		if (author?.href == null) {
			// oxlint-disable-next-line react/no-array-index-key -- Static, server-rendered parts.
			return <Fragment key={index}>{part.value}</Fragment>;
		}

		return (
			// oxlint-disable-next-line react/no-array-index-key -- Static, server-rendered parts.
			<NextLink href={localizeHref(author.href, author.locale ?? currentLocale)} key={index}>
				{part.value}
			</NextLink>
		);
	});

	const hasByline = authors.length > 0 || description != null;

	return (
		<figure className="border-s-4 border-(--tw-prose-quote-borders) ps-[1em]">
			<blockquote className="border-s-0! ps-0! mbs-0! mbe-0!">{props.children}</blockquote>
			{hasByline ? (
				/** Outside `prose`, so the portraits don't get its image margins. */
				<figcaption className="not-prose flex items-center gap-4 leading-snug text-(--tw-prose-body) mbs-5 [&_a]:font-medium [&_a]:underline [&_a]:hover:decoration-2">
					{portraits.length > 0 ? (
						<div className="flex shrink-0">
							{portraits.map((author, index) => (
								<ApiImage
									alt=""
									className={cn(
										"rounded-full object-cover ring-2 ring-background-base block-12 inline-12",
										index > 0 && "-ms-2",
									)}
									height={48}
									image={author.image}
									// oxlint-disable-next-line react/no-array-index-key -- Authors carry no id of their own.
									key={index}
									sizes="3rem"
									width={48}
								/>
							))}
						</div>
					) : null}
					<div>
						{authors.length > 0 ? (
							<cite className="block font-semibold text-(--tw-prose-quotes) not-italic">{names}</cite>
						) : null}
						{description != null ? (
							<div className="text-[0.875em] text-(--tw-prose-captions) mbs-0.5">{description}</div>
						) : null}
					</div>
				</figcaption>
			) : null}
		</figure>
	);
}

/**
 * A code block, highlighted on the server in the theme the cms's editor uses (see `lib/code-highlighting.ts`), each
 * token coloured inline. A language the site has no grammar for shows as plain text.
 *
 * Keeps the typography plugin's spacing, padding, rounding and scrolling for a `pre`, but not its dark background and
 * light text, which the theme's inline colours override; a hairline sets the white panel off from the page. Set in the
 * site's code font, which the browser's monospace default for `pre` would not be.
 */
async function CodeBlock(props: Readonly<{ code: string; language: string | null }>): Promise<ReactNode> {
	const { code, language } = props;

	const highlighted = await highlightCode(code, language);

	return (
		<pre
			className="border border-stroke-weak font-code"
			data-language={language ?? undefined}
			style={{ backgroundColor: highlighted.backgroundColor, color: highlighted.color }}
		>
			<code>
				{highlighted.lines.map((line, lineIndex) => (
					// oxlint-disable-next-line react/no-array-index-key -- Lines carry no id of their own; the list is server-rendered and never reordered.
					<Fragment key={lineIndex}>
						{lineIndex > 0 ? "\n" : null}
						{line.map((token, tokenIndex) => (
							<span
								// oxlint-disable-next-line react/no-array-index-key -- See above.
								key={tokenIndex}
								style={{
									color: token.color,
									fontStyle: token.isItalic ? "italic" : undefined,
									fontWeight: token.isBold ? "bold" : undefined,
									textDecoration: token.isUnderlined ? "underline" : undefined,
								}}
							>
								{token.content}
							</span>
						))}
					</Fragment>
				))}
			</code>
		</pre>
	);
}

function renderCodeBlockNode(
	props: Readonly<{ node: { attrs?: Record<string, unknown> | null; textContent: string } }>,
): ReactNode {
	const language = props.node.attrs?.language;

	return <CodeBlock code={props.node.textContent} language={typeof language === "string" ? language : null} />;
}

/**
 * A diagram, as the drawing the api made of its source: sanitized svg markup, inserted as it is. The drawing has no
 * background and draws in `currentColor`, so it takes the body text's colour; it keeps its own size, in pt, unless the
 * column is narrower, and is centred when it is not.
 *
 * The drawing is named by the node's `alt` as one image: the alt describes what it shows, and the caption, if any, adds
 * context without repeating it. The `figure` itself does not take `role="img"`, which would hide the caption from
 * assistive technology, and the caption is not referenced as a description either, since the screen readers which read
 * a caption would then read it twice. A caption is set like any caption inside prose.
 *
 * The cms requires an alt before a diagram is applied, but does not enforce it on save, so content without one can
 * still arrive. An image must have a name, so the caption names the drawing then; without a caption either, the drawing
 * is not presented as one image, which leaves the labels drawn inside it to be read.
 *
 * The alt can only summarise a diagram. What it shows in full - its connections, and how its nodes are grouped -
 * follows as text, in a disclosure below the figure (see {@link DiagramTextVersion}), for anyone who cannot see the
 * drawing or would rather read it. Below the figure rather than inside it, so the caption stays right under the
 * drawing.
 *
 * A source which does not draw (`svg` is `null`) renders nothing: the source itself would mean nothing to a reader.
 */
function DiagramNode(props: Readonly<{ node: { attrs?: Record<string, unknown> | null } }>): ReactNode {
	const attrs = props.node.attrs ?? null;
	const svg = attrs?.svg;

	const captionId = useId();

	if (typeof svg !== "string" || svg === "") {
		return null;
	}

	const alt = typeof attrs?.alt === "string" ? attrs.alt.trim() : "";
	const renderedCaption = renderInlineRichText(attrs?.caption);
	const structure = parseDiagramStructure(attrs?.structure);

	const imageProps =
		alt !== ""
			? ({ "aria-label": alt, role: "img" } as const)
			: renderedCaption != null
				? ({ "aria-labelledby": captionId, role: "img" } as const)
				: null;

	return (
		<Fragment>
			<figure className={cn(structure != null && "mbe-0")}>
				<div
					{...imageProps}
					className="flex justify-center [&>svg]:block-auto [&>svg]:max-inline-full"
					// Sanitized by the api, which allows only the elements graphviz draws with, and no scripts, links or styles.
					dangerouslySetInnerHTML={{ __html: svg }}
				/>
				{renderedCaption != null ? <figcaption id={captionId}>{renderedCaption}</figcaption> : null}
			</figure>
			{structure != null ? <DiagramTextVersion structure={structure} /> : null}
		</Fragment>
	);
}

/**
 * A diagram's text version: the graph's title, its connections as a list - "a to b", or "a and b" where they have no
 * direction, with the text drawn on a connection after it - the nodes connected to nothing, and the groups drawn around
 * nodes. The arrow between two nodes is only drawn; a screen reader reads the word instead.
 *
 * Closed until opened, in caption-sized type, so it does not compete with the text around the diagram.
 */
function DiagramTextVersion(props: Readonly<{ structure: DiagramStructure }>): ReactNode {
	const { structure } = props;

	const t = useTranslations();
	const currentLocale = useLocale();

	const listFormatter = new Intl.ListFormat(currentLocale, { style: "long", type: "conjunction" });

	const connected = new Set(structure.edges.flatMap((edge) => [edge.from, edge.to]));
	const unconnected = structure.nodes.filter((node) => !connected.has(node));

	return (
		<details className="mbs-3 text-caption text-text-weak [&_li]:my-1 [&_p]:my-2 [&_ul]:my-2">
			<summary className="cursor-pointer font-medium hover:text-text-strong">
				{t("Text version of the diagram")}
			</summary>
			{structure.title != null ? <p>{structure.title}</p> : null}
			{structure.edges.length > 0 ? (
				<ul>
					{structure.edges.map((edge, index) => (
						// oxlint-disable-next-line react/no-array-index-key -- Connections carry no id of their own, and may repeat.
						<li key={index}>
							{edge.from} <span aria-hidden={true}>{structure.isDirected ? "→" : "–"}</span>
							<span className="sr-only">{structure.isDirected ? t("to") : t("and")}</span> {edge.to}
							{edge.label != null ? `: ${edge.label}` : null}
						</li>
					))}
				</ul>
			) : null}
			{unconnected.length > 0 ? (
				<p>{t("Not connected: {nodes}", { nodes: listFormatter.format(unconnected) })}</p>
			) : null}
			{structure.groups.length > 0 ? (
				<ul>
					{structure.groups.map((group, index) => (
						// oxlint-disable-next-line react/no-array-index-key -- Groups carry no id of their own, and may repeat.
						<li key={index}>
							{group.label != null ? `${group.label}: ` : `${t("Group")}: `}
							{listFormatter.format(group.nodes)}
						</li>
					))}
				</ul>
			) : null}
		</details>
	);
}

const nodeMapping = {
	buttonLink: ButtonLinkNode,
	codeBlock: renderCodeBlockNode,
	diagram: DiagramNode,
	footnote: FootnoteNode,
	heading: renderHeadingNode,
	leadIn: renderLeadInNode,
	placeholderValue: renderPlaceholderValueNode,
	quoteBlock: QuoteBlockNode,
	table: renderTableNode,
};

interface InlineRichTextProps {
	/** A `{ doc > paragraph }` value, e.g. a content block's `caption`. */
	content: unknown;
}

export function InlineRichText(props: Readonly<InlineRichTextProps>): ReactNode {
	return renderInlineRichText(props.content);
}

interface FootnotesProps {
	notes: Array<JSONContent | null>;
}

/** Rendered outside the typography plugin's `prose` scope, so links are styled here. */
export function Footnotes(props: Readonly<FootnotesProps>): ReactNode {
	const t = useTranslations();

	const headingId = useId();

	return (
		<section
			aria-labelledby={headingId}
			className="clear-both border-bs border-stroke-weak text-caption mbs-14 pbs-8"
			role="doc-endnotes"
		>
			<h2 className="sr-only" id={headingId}>
				{t("Footnotes")}
			</h2>
			<ol className="flex list-decimal flex-col gap-3 ps-6 marker:text-text-weak marker:tabular-nums [&_a]:font-medium [&_a]:text-text-accent">
				{props.notes.map((note, index) => {
					const number = index + 1;

					return (
						<li
							className="wrap-anywhere ps-1 [&_a:not([role=doc-backlink])]:underline"
							id={`fn${String(number)}`}
							// oxlint-disable-next-line react/no-array-index-key -- Footnotes carry no id of their own; the list is server-rendered and never reordered.
							key={index}
						>
							{renderInlineRichText(note)}
							{"\u00A0"}
							<a
								aria-label={t("Back to footnote {number} in the text", { number: String(number) })}
								href={`#fnref${String(number)}`}
								role="doc-backlink"
							>
								{"↩"}
							</a>
						</li>
					);
				})}
			</ol>
		</section>
	);
}

interface RichTextContentProps {
	/** Footnote markers must already be numbered, see {@link numberFootnotes}. Does not list the notes. */
	content: unknown;
	className?: string;
}

/** `max-inline-none`: the surrounding column sets the measure, so text and blocks share one width. */
export const richTextClassName =
	"leading-reading prose md:prose-lg max-inline-none prose-h2:mbs-10 md:prose-h2:mbs-14 prose-h4:text-lg md:prose-h4:text-xl prose-a:font-medium prose-a:hover:decoration-2 prose-headings:[&_a]:font-[inherit]";

export function RichTextContent(props: Readonly<RichTextContentProps>): ReactNode {
	const { content, className } = props;

	if (isEmptyRichTextDocument(content as JSONContent | null | undefined)) {
		return null;
	}

	return (
		<div className={cn(richTextClassName, className)}>
			{renderToReactElement({
				content: content as JSONContent,
				extensions,
				options: { markMapping, nodeMapping, unhandledMark: renderUnhandled, unhandledNode: renderUnhandled },
			})}
		</div>
	);
}

interface RichTextProps {
	content: unknown;
	className?: string;
}

/** A standalone document, which numbers and lists its own footnotes. For content blocks, use `ContentBlocks`. */
export function RichText(props: Readonly<RichTextProps>): ReactNode {
	const { content, className } = props;
	const numbered = numberFootnotes(identifyHeadings(content));
	const footnotes = collectFootnotes(numbered);

	return (
		<Fragment>
			<RichTextContent className={className} content={numbered} />
			{footnotes.length > 0 ? <Footnotes notes={footnotes} /> : null}
		</Fragment>
	);
}
