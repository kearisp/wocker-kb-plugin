import {KbProvider} from "./KbProvider";


enum KbAccountTypeEnum {
    ATLASSIAN = "atlassian",
    TRELLO = "trello"
}

export type KbAccountType = KbAccountTypeEnum;

export const KbAccountType = Object.assign({}, KbAccountTypeEnum, {
    label: (type: KbAccountType): string => {
        switch(type) {
            case KbAccountType.ATLASSIAN:
                return "Atlassian";

            case KbAccountType.TRELLO:
                return "Trello";

            default:
                return type;
        }
    },
    supportedProviders: (type: KbAccountType): KbProvider[] => {
        switch(type) {
            case KbAccountType.ATLASSIAN:
                return [KbProvider.JIRA, KbProvider.CONFLUENCE];

            case KbAccountType.TRELLO:
                return [KbProvider.TRELLO];

            default:
                return [];
        }
    },
    options: () => KbAccountType.values().map((type) => {
        return {
            label: KbAccountType.label(type),
            value: type
        };
    }),
    values: () => Object.values(KbAccountTypeEnum)
});
