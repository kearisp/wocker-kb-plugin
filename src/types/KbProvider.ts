enum KbProviderEnum {
    JIRA = "jira",
    CONFLUENCE = "confluence",
    TRELLO = "trello"
}

export type KbProvider = KbProviderEnum;

export const KbProvider = Object.assign({}, KbProviderEnum, {
    label: (provider: KbProvider): string => {
        switch(provider) {
            case KbProvider.JIRA:
                return "Jira";

            case KbProvider.CONFLUENCE:
                return "Confluence";

            case KbProvider.TRELLO:
                return "Trello";

            default:
                return provider;
        }
    },
    options: () => KbProvider.values().map((provider) => {
        return {
            label: KbProvider.label(provider),
            value: provider
        };
    }),
    values: () => Object.values(KbProviderEnum)
});
