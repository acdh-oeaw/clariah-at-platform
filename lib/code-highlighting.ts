import { cacheLife } from "next/cache";
import { type HighlighterCore, type ThemedToken, createHighlighterCoreSync } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import css from "shiki/langs/css.mjs";
import html from "shiki/langs/html.mjs";
import javascript from "shiki/langs/javascript.mjs";
import json from "shiki/langs/json.mjs";
import latex from "shiki/langs/latex.mjs";
import markdown from "shiki/langs/markdown.mjs";
import python from "shiki/langs/python.mjs";
import r from "shiki/langs/r.mjs";
import shellscript from "shiki/langs/shellscript.mjs";
import sparql from "shiki/langs/sparql.mjs";
import sql from "shiki/langs/sql.mjs";
import turtle from "shiki/langs/turtle.mjs";
import typescript from "shiki/langs/typescript.mjs";
import xml from "shiki/langs/xml.mjs";
import yaml from "shiki/langs/yaml.mjs";
import githubLight from "shiki/themes/github-light.mjs";

/**
 * The shiki grammar for each `codeBlock` language the api can send (`codeBlockLanguageIds` in
 * `acdh-oeaw/knowledge-base`'s `packages/database/lib/code-block-languages.ts`), by the grammar's name. The same
 * mapping the cms's editor highlights with (`shikiGrammars` in `packages/ui/lib/rich-text-code-block.tsx`), so a block
 * reads the same on the site as where it was written.
 *
 * `xquery` has no shiki grammar and is missing here on purpose: it shows as plain text, like a language the site does
 * not know yet.
 */
const grammars = {
	bash: { name: "shellscript", grammar: shellscript },
	css: { name: "css", grammar: css },
	html: { name: "html", grammar: html },
	javascript: { name: "javascript", grammar: javascript },
	json: { name: "json", grammar: json },
	latex: { name: "latex", grammar: latex },
	markdown: { name: "markdown", grammar: markdown },
	python: { name: "python", grammar: python },
	r: { name: "r", grammar: r },
	sparql: { name: "sparql", grammar: sparql },
	sql: { name: "sql", grammar: sql },
	turtle: { name: "turtle", grammar: turtle },
	typescript: { name: "typescript", grammar: typescript },
	xml: { name: "xml", grammar: xml },
	yaml: { name: "yaml", grammar: yaml },
} as const;

type HighlightedLanguage = keyof typeof grammars;

/**
 * The theme the cms's editor uses for its light scheme. The site has no dark scheme, so it needs no second theme, and
 * the colours go inline on each token rather than through the dual-theme css variables.
 */
const theme = "github-light";

let highlighter: HighlighterCore | null = null;

/**
 * Created on first use, and each grammar loaded the first time a block needs it, not up front: loading a grammar and
 * compiling its patterns on first use costs from a few to over a hundred milliseconds, all fifteen together seconds,
 * and a page usually has code in one language, if any.
 */
function getHighlighter(language: HighlightedLanguage | null): HighlighterCore {
	highlighter ??= createHighlighterCoreSync({
		engine: createJavaScriptRegexEngine(),
		langs: [],
		themes: [githubLight],
	});

	if (language != null && !highlighter.getLoadedLanguages().includes(grammars[language].name)) {
		highlighter.loadLanguageSync(grammars[language].grammar);
	}

	return highlighter;
}

function isHighlightedLanguage(language: string | null): language is HighlightedLanguage {
	return language != null && Object.hasOwn(grammars, language);
}

/** One run of text in a highlighted line, with the style the theme gives it. */
export interface HighlightedToken {
	content: string;
	color: string | undefined;
	isItalic: boolean;
	isBold: boolean;
	isUnderlined: boolean;
}

export interface HighlightedCode {
	/** One entry per line of the code, without its line break. */
	lines: Array<Array<HighlightedToken>>;
	/** The theme's text colour. */
	color: string | undefined;
	/** The theme's background colour. */
	backgroundColor: string | undefined;
}

/** Shiki's font style bit flags (`FontStyle` in `vscode-textmate`, a `const enum` which cannot be imported). */
const italic = 1;
const bold = 2;
const underline = 4;

function toHighlightedToken(token: ThemedToken): HighlightedToken {
	const fontStyle = token.fontStyle ?? 0;

	return {
		content: token.content,
		color: token.color,
		isItalic: (fontStyle & italic) !== 0,
		isBold: (fontStyle & bold) !== 0,
		isUnderlined: (fontStyle & underline) !== 0,
	};
}

/**
 * Highlights the text of a `codeBlock` node. A `null` language, one without a shiki grammar (`xquery`), or one the site
 * does not know - the api's list may grow before the site's does - is highlighted as plain text: the theme's colours,
 * but one token per line.
 *
 * Cached, because shiki's tokenizer reads `Date.now()`, which is not allowed while prerendering outside a cache scope.
 * The result only depends on the arguments, so it can be kept for as long as possible.
 */
// oxlint-disable-next-line typescript/require-await -- "use cache" functions must be async.
export async function highlightCode(code: string, language: string | null): Promise<HighlightedCode> {
	"use cache";
	cacheLife("max");

	const highlightedLanguage = isHighlightedLanguage(language) ? language : null;

	const result = getHighlighter(highlightedLanguage).codeToTokens(code, {
		lang: highlightedLanguage != null ? grammars[highlightedLanguage].name : "text",
		theme,
	});

	return {
		lines: result.tokens.map((line) => line.map((token) => toHighlightedToken(token))),
		color: result.fg,
		backgroundColor: result.bg,
	};
}
