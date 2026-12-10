import { useExtracted } from "next-intl";

export function useRoleLabel(): (role: string) => string {
	const t = useExtracted();
	return (value: string) => {
		switch (value) {
			case "institutional_representative": {
				return t("Vetreter*in");
			}
			case "institutional_representative_deputy": {
				return t("Stellvertreter*in");
			}
			default: {
				return value;
			}
		}
	};
}
