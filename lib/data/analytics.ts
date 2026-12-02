import "server-only";

import { cacheLife } from "next/cache";
import * as v from "valibot";

import { env } from "#/configs/env.config.ts";
import { type SearchPage, getSearchEventAction, searchEventSubjects, searchPages } from "#/lib/analytics/search.ts";
import { cachedSitemap } from "#/lib/data/api-cache.ts";
import { type StaticPathname, staticPathnames, toPublicPathname } from "#/lib/data/sitemap.ts";
import { type IntlLocale, locales } from "#/lib/i18n/locales.ts";
import { localizeHref } from "#/lib/navigation/convert.ts";

/** How many months the analytics page shows, up to and including the current one. */
export const analyticsMonths = 12;

/** How many days, up to and including today, the analytics page reports searches and filters for. */
export const searchAnalyticsDays = 90;

/**
 * Keywords are only listed when searched in at least this many visits: they are free text, which may say who searched
 * for them, and the analytics page is public.
 */
export const minKeywordVisits = 3;

/** How many pages, and keywords and filter values per list page, the analytics page lists at most. */
const maxRows = 15;

export interface MonthlyVisits {
	/** `YYYY-MM`, in the time zone of the site in matomo. */
	month: string;
	visits: number;
	/**
	 * `null` when matomo does not process unique visitors for months - see `enable_processing_unique_visitors_month` in
	 * its `config.ini.php`.
	 */
	uniqueVisitors: number | null;
	pageViews: number;
	/** Searches on the list pages. `null` for months before the first with any, taken to be before they were tracked. */
	searches: number | null;
}

/** Matomo answers a failed api call with a `200`, and the error in the body. */
const ErrorResponseSchema = v.object({ result: v.literal("error"), message: v.string() });

const MonthSchema = v.union([
	v.object({ nb_visits: v.number(), nb_uniq_visitors: v.optional(v.number()) }),
	/** A month without visits, including those before the site was added to matomo. */
	v.pipe(
		v.tuple([]),
		v.transform(() => {
			return { nb_visits: 0, nb_uniq_visitors: 0 };
		}),
	),
]);

const MonthKeySchema = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}$/));

/** Keyed by `YYYY-MM`. */
const MonthsResponseSchema = v.record(MonthKeySchema, MonthSchema);

const ActionsMonthSchema = v.union([
	v.object({ nb_pageviews: v.optional(v.number(), 0), nb_searches: v.optional(v.number(), 0) }),
	/** A month without actions. */
	v.pipe(
		v.tuple([]),
		v.transform(() => {
			return { nb_pageviews: 0, nb_searches: 0 };
		}),
	),
]);

/** Keyed by `YYYY-MM`. */
const ActionsMonthsResponseSchema = v.record(MonthKeySchema, ActionsMonthSchema);

const EventRowSchema = v.object({
	label: v.string(),
	nb_events: v.number(),
	nb_visits: v.number(),
	/** `null` for events tracked without a value, e.g. pagination. */
	max_event_value: v.nullish(v.number()),
});

/** Events by action, each with its events by name as a subtable - asked for with `expanded`. */
const EventsResponseSchema = v.array(
	v.object({ ...EventRowSchema.entries, subtable: v.optional(v.array(EventRowSchema), []) }),
);

const PageUrlRowSchema = v.object({
	nb_hits: v.number(),
	/** Absent on rows which are not a page, e.g. the one summing up those beyond matomo's row limit. */
	url: v.optional(v.string()),
});

const PageUrlsResponseSchema = v.array(PageUrlRowSchema);

/**
 * Calls a method of Matomo's reporting api for the site. `null` when no matomo token, base url or site id is
 * configured.
 *
 * The token is sent in the request body, never in the url, where it would end up in access logs.
 */
async function callMatomo(method: string, params: Record<string, string>): Promise<unknown> {
	const token = env.MATOMO_API_TOKEN;
	const baseUrl = env.NEXT_PUBLIC_APP_MATOMO_BASE_URL;
	const siteId = env.NEXT_PUBLIC_APP_MATOMO_ID;

	if (token == null || baseUrl == null || siteId == null) {
		return null;
	}

	const url = new URL("./index.php", baseUrl);
	url.search = new URLSearchParams({
		module: "API",
		method,
		idSite: String(siteId),
		format: "JSON",
		...params,
	}).toString();

	const response = await fetch(url, {
		method: "POST",
		headers: { accept: "application/json" },
		body: new URLSearchParams({ token_auth: token }),
	});

	if (!response.ok) {
		throw new Error(`Matomo api error: ${String(response.status)} ${response.statusText}`);
	}

	const data: unknown = await response.json();

	const error = v.safeParse(ErrorResponseSchema, data);
	if (error.success) {
		throw new Error(`Matomo api error: ${error.output.message}`);
	}

	return data;
}

/**
 * Visits, unique visitors, page views and searches per month, oldest first, ending with the current month, which is
 * still in progress. `null` when analytics are not configured.
 *
 * Matomo archives the current month's reports periodically - by default at most every 15 minutes, or on its cron job's
 * schedule - so an hour's cache leaves the numbers about an hour behind at most.
 */
export async function getMonthlyVisits(): Promise<Array<MonthlyVisits> | null> {
	"use cache";
	cacheLife("hours");

	const params = { period: "month", date: `last${String(analyticsMonths)}` };

	const [visits, actions] = await Promise.all([
		callMatomo("VisitsSummary.get", params),
		callMatomo("Actions.get", params),
	]);

	if (visits == null || actions == null) {
		return null;
	}

	const actionsByMonth = v.parse(ActionsMonthsResponseSchema, actions);
	let isSearchTracked = false;

	return Object.entries(v.parse(MonthsResponseSchema, visits))
		.toSorted(([a], [b]) => a.localeCompare(b))
		.map(([month, value]) => {
			const monthActions = actionsByMonth[month];
			const monthSearches = monthActions?.nb_searches ?? 0;
			isSearchTracked ||= monthSearches > 0;

			return {
				month,
				visits: value.nb_visits,
				uniqueVisitors: value.nb_uniq_visitors ?? null,
				pageViews: monthActions?.nb_pageviews ?? 0,
				searches: isSearchTracked ? monthSearches : null,
			};
		});
}

/** A path as matomo and the sitemap may both spell it: percent-encoded, without a trailing slash. */
function normalizePathname(pathname: string): string {
	const normalized = new URL(pathname, "http://localhost").pathname;

	return normalized.length > 1 ? normalized.replace(/\/+$/, "") : normalized;
}

/**
 * Page views per path over the last `searchAnalyticsDays` days, keyed by normalized path. Page views are tracked
 * without search params, see `getPageViewUrl`, so each page has one row. `null` when analytics are not configured.
 */
async function getPageViewsByPathname(): Promise<Record<string, number> | null> {
	"use cache";
	cacheLife("hours");

	const data = await callMatomo("Actions.getPageUrls", {
		period: "range",
		date: `last${String(searchAnalyticsDays)}`,
		flat: "1",
		filter_limit: "-1",
	});

	if (data == null) {
		return null;
	}

	const pageViews: Record<string, number> = {};

	for (const row of v.parse(PageUrlsResponseSchema, data)) {
		if (row.url == null) {
			continue;
		}

		const pathname = normalizePathname(new URL(row.url).pathname);
		pageViews[pathname] = (pageViews[pathname] ?? 0) + row.nb_hits;
	}

	return pageViews;
}

export interface PageTranslationViews {
	locale: IntlLocale;
	/** The page's path in this locale, with its locale prefix. */
	href: string;
	/** `null` for a listing page which no content backs, see `listing`. */
	title: string | null;
	pageViews: number;
}

export interface PageViews {
	/** The page's paths in all its locales. */
	key: string;
	/** For a listing page which no content backs, and which therefore has no title from the api, its locale-less path. */
	listing: StaticPathname | null;
	/** The page in each locale it exists in, in the order of `locales`. */
	translations: Array<PageTranslationViews>;
	/** Page views of all its translations. */
	pageViews: number;
}

/**
 * The most viewed pages over the last `searchAnalyticsDays` days, with each page's translations counted together, and
 * listed separately as well. Only pages in the sitemap are listed, along with the listing pages which no content backs:
 * the urls matomo counts include those not found, and search params, see `getPageViewUrl`. `null` when analytics are
 * not configured.
 *
 * Not cached itself: matomo's numbers and the sitemap are cached each on their own, for as long as each stays current.
 */
export async function getTopPages(): Promise<Array<PageViews> | null> {
	const [pageViews, sitemap] = await Promise.all([getPageViewsByPathname(), cachedSitemap()]);

	if (pageViews == null) {
		return null;
	}

	function getPageViews(href: string): number {
		return pageViews?.[href] ?? 0;
	}

	const titles = new Map(
		sitemap.data.map((entry) => [normalizePathname(toPublicPathname(entry)), entry.title] as const),
	);

	/** Keyed by `PageViews.key`: every translation of a page lists the same alternates. */
	const pages = new Map<string, PageViews>();

	for (const entry of sitemap.data) {
		const translations = locales.flatMap((locale) => {
			const alternate = entry.alternates.find((alternate) => alternate.locale === locale);

			if (alternate == null) {
				return [];
			}

			const href = normalizePathname(toPublicPathname(alternate));

			return [{ locale, href, title: titles.get(href) ?? null, pageViews: getPageViews(href) }];
		});

		const key = translations.map((translation) => translation.href).join(" ");

		if (translations.length > 0 && !pages.has(key)) {
			pages.set(key, createPageViews(key, null, translations));
		}
	}

	const hrefs = new Set(
		[...pages.values()].flatMap((page) => page.translations.map((translation) => translation.href)),
	);

	for (const pathname of staticPathnames) {
		const translations = locales.map((locale) => {
			const href = normalizePathname(localizeHref(pathname, locale));

			return { locale, href, title: null, pageViews: getPageViews(href) };
		});

		/** Content backing a listing page gives it its title, see `listingHrefByPageSlug` in the api. */
		if (translations.some((translation) => hrefs.has(translation.href))) {
			continue;
		}

		const key = translations.map((translation) => translation.href).join(" ");
		pages.set(key, createPageViews(key, pathname, translations));
	}

	return [...pages.values()]
		.filter((page) => page.pageViews > 0)
		.toSorted((a, b) => b.pageViews - a.pageViews)
		.slice(0, maxRows);
}

function createPageViews(
	key: string,
	listing: StaticPathname | null,
	translations: Array<PageTranslationViews>,
): PageViews {
	return {
		key,
		listing,
		translations,
		pageViews: translations.reduce((sum, translation) => sum + translation.pageViews, 0),
	};
}

export interface KeywordUsage {
	keyword: string;
	searches: number;
}

export interface FilterUsage {
	/** The facet's name in the page's url, e.g. `type`. */
	filter: string;
	value: string;
	/** How often the value was selected. */
	selections: number;
}

export interface PageSearchAnalytics {
	page: SearchPage;
	searches: number;
	/** Searches which found nothing. */
	searchesWithoutResults: number;
	/** The most searched keywords, lowercased, searched in at least `minKeywordVisits` visits. */
	keywords: Array<KeywordUsage>;
	/** The filter values selected most often. */
	filters: Array<FilterUsage>;
}

/**
 * Searches and filters per list page over the last `searchAnalyticsDays` days, read from the events `SearchTracker`
 * tracks - see `getSearchCommands`. Matomo's site search reports do not tell the list pages apart, nor would a segment:
 * segments select whole visits. `null` when analytics are not configured.
 *
 * A keyword counts as without results when none of its searches found anything, which is close enough: the number of
 * results only changes as content is added or removed.
 */
export async function getSearchAnalytics(): Promise<Array<PageSearchAnalytics> | null> {
	"use cache";
	cacheLife("hours");

	const data = await callMatomo("Events.getAction", {
		period: "range",
		date: `last${String(searchAnalyticsDays)}`,
		secondaryDimension: "eventName",
		expanded: "1",
		filter_limit: "-1",
	});

	if (data == null) {
		return null;
	}

	const actions = new Map(v.parse(EventsResponseSchema, data).map((row) => [row.label, row.subtable]));

	return searchPages.map((page) => {
		const keywords = actions.get(getSearchEventAction(page, searchEventSubjects.keyword)) ?? [];
		const prefix = getSearchEventAction(page, "");

		const filters: Array<FilterUsage> = [];
		for (const [action, names] of actions) {
			const filter = action.slice(prefix.length);

			if (!action.startsWith(prefix) || filter === searchEventSubjects.keyword || filter === searchEventSubjects.page) {
				continue;
			}

			for (const row of names) {
				filters.push({ filter, value: row.label, selections: row.nb_events });
			}
		}

		return {
			page,
			searches: keywords.reduce((sum, row) => sum + row.nb_events, 0),
			searchesWithoutResults: keywords
				.filter((row) => row.max_event_value === 0)
				.reduce((sum, row) => sum + row.nb_events, 0),
			keywords: keywords
				.filter((row) => row.nb_visits >= minKeywordVisits)
				.toSorted((a, b) => b.nb_events - a.nb_events)
				.slice(0, maxRows)
				.map((row) => {
					return { keyword: row.label, searches: row.nb_events };
				}),
			filters: filters.toSorted((a, b) => b.selections - a.selections).slice(0, maxRows),
		};
	});
}
