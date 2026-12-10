import { useExtracted } from "next-intl";
import type { ReactNode } from "react";

import { useRoleLabel } from "#/app/(app)/[locale]/(default)/consortium/_components/role-labels";
import { DetailCard } from "#/app/(app)/[locale]/_components/detail-card.tsx";
import { ContentBlocks } from "#/components/content-blocks.tsx";
import { ApiImage } from "#/components/image";
import { api, type Institution as InstitutionProps } from "#/lib/data/api-client.ts";

export function Member(props: InstitutionProps): ReactNode {
	const { description, name, representatives } = props;

	const getRoleLabel = useRoleLabel();
	const t = useExtracted();
	const representative = representatives.find((r) => r.role === "institutional_representative");
	const representative_deputies = representatives.filter((r) => r.role === "institutional_representative_deputy");

	return (
		<DetailCard image={null} title={name}>
			<div className="flex flex-col gap-x-20 gap-y-8 lg:flex-row lg:items-start">
				<div className="flex-1 min-w-0 max-w-prose">
					<ContentBlocks blocks={description} />
				</div>
				<section className="lg:sticky lg:top-8 lg:w-75 lg:shrink-0 lg:border-l-2 lg:ps-8 lg:border-primary-300">
					<h2 className="sr-only">{t("Vertreter*innen")}</h2>
					<dl className="flex flex-col gap-y-4">
						{representative && <PersonEntry person={representative} role={t("Vertreter*in")} />}
						{representative_deputies.map((deputy) => (
							<PersonEntry key={deputy.id} person={deputy} role={t("Stellvertreter*in")} />
						))}
					</dl>
				</section>
			</div>
		</DetailCard>
	);
}

function PersonEntry({ person, role }: { person: InstitutionProps["representatives"][number]; role: string }) {
	return (
		<div className="grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[1fr_auto_auto_1fr] gap-x-4">
			<dt className="col-start-2 row-start-3 text-sm opacity-75">{role}</dt>
			<dd className="contents">
				{person.image && (
					<ApiImage
						className="col-start-1 row-span-4 row-start-1 block-28 inline-28"
						fetchPriority="high"
						image={person.image}
						loading="eager"
						sizes="7rem"
					/>
				)}
				<span className="col-start-2 row-start-2 font-semibold">{person.name}</span>
			</dd>
		</div>
	);
}
