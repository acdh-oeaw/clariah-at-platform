import { useExtracted, useFormatter, useLocale } from "next-intl";
import { type ReactNode, useId } from "react";

import { Link } from "#/components/link.tsx";
import { type PageViews, getTopPages, searchAnalyticsDays } from "#/lib/data/analytics.ts";
import type { StaticPathname } from "#/lib/data/sitemap.ts";
import { getIntlLanguage, locales } from "#/lib/i18n/locales.ts";

/**
 * The most viewed pages over the last `searchAnalyticsDays` days, with the page views of all their translations, and of
 * each.
 */
export async function TopPages(): Promise<ReactNode> {
	const pages = await getTopPages();

	if (pages == null) {
		return null;
	}

	return <TopPagesContent pages={pages} />;
}

interface TopPagesContentProps {
	pages: ReadonlyArray<PageViews>;
}

function TopPagesContent(props: Readonly<TopPagesContentProps>): ReactNode {
	const { pages } = props;

	const t = useExtracted();
	const format = useFormatter();
	const locale = useLocale();
	const id = useId();

	const listingTitles: Record<StaticPathname, string> = {
		"/": t("Startseite"),
		"/events": t("Events"),
		"/imprint": t("Impressum"),
		"/news": t("News"),
	};

	const languageNames = new Intl.DisplayNames([locale], { type: "language" });

	/** The page in the current locale, or else in the first it exists in. */
	function getTranslation(page: PageViews) {
		return page.translations.find((translation) => translation.locale === locale) ?? page.translations[0]!;
	}

	function getTitle(page: PageViews): string {
		if (page.listing != null) {
			return listingTitles[page.listing];
		}

		const translation = getTranslation(page);

		return (
			translation.title ?? page.translations.find((translation) => translation.title != null)?.title ?? translation.href
		);
	}

	return (
		<section aria-labelledby={`${id}-heading`} className="flex flex-col gap-y-8">
			<h2 className="text-h2" id={`${id}-heading`}>
				{t("Meistbesuchte Seiten")}
			</h2>
			<p className="max-w-prose">
				{t(
					"Die Seiten mit den meisten Aufrufen in den vergangenen {days} Tagen, über alle Sprachen hinweg und pro Sprache. Seiten, die es in einer Sprache nicht gibt, sind mit einem Strich markiert.",
					{ days: String(searchAnalyticsDays) },
				)}
			</p>
			<div className="overflow-x-auto">
				<table className="w-full text-start">
					<thead>
						<tr className="border-b-2 border-stroke-strong">
							<th className="py-3 pe-6 text-start" scope="col">
								{t("Seite")}
							</th>
							<th className="py-3 ps-6 text-end" scope="col">
								{t("Seitenaufrufe")}
							</th>
							{locales.map((pageLocale) => (
								<th key={pageLocale} className="py-3 ps-6 text-end" scope="col">
									{languageNames.of(getIntlLanguage(pageLocale)) ?? pageLocale}
								</th>
							))}
						</tr>
					</thead>
					<tbody>
						{pages.length > 0 ? (
							pages.map((page) => (
								<tr key={page.key} className="border-b border-stroke-weak">
									<th className="py-3 pe-6 text-start font-regular wrap-anywhere" scope="row">
										<Link
											className="underline hover:no-underline"
											href={getTranslation(page).href}
											hrefLang={getTranslation(page).locale !== locale ? getTranslation(page).locale : undefined}
											prefetch={false}
											variant="unstyled"
										>
											{getTitle(page)}
										</Link>
									</th>
									<td className="py-3 ps-6 text-end tabular-nums">{format.number(page.pageViews)}</td>
									{locales.map((pageLocale) => {
										const translation = page.translations.find((translation) => translation.locale === pageLocale);

										return (
											<td key={pageLocale} className="py-3 ps-6 text-end tabular-nums">
												{translation != null ? format.number(translation.pageViews) : "–"}
											</td>
										);
									})}
								</tr>
							))
						) : (
							<tr>
								<td className="py-3" colSpan={2 + locales.length}>
									{t("Bisher wurden keine Seitenaufrufe erfasst.")}
								</td>
							</tr>
						)}
					</tbody>
				</table>
			</div>
		</section>
	);
}

export function TopPagesSkeleton(): ReactNode {
	const t = useExtracted();

	return (
		<div
			aria-busy={true}
			aria-label={t("Seitenstatistik wird geladen …")}
			className="flex flex-col gap-y-8"
			role="status"
		>
			<div className="h-12 w-1/2 animate-pulse rounded-md bg-primary-100" />
			<div className="h-96 animate-pulse rounded-md bg-primary-100" />
		</div>
	);
}
