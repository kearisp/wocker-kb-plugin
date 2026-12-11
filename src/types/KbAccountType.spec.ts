import {describe, it, expect} from "@jest/globals";
import {KbAccountType} from "./KbAccountType";
import {KbProvider} from "./KbProvider";


describe("KbAccountType", () => {
    describe("supportedProviders", () => {
        it("lets an Atlassian account connect to Jira and Confluence", () => {
            expect(KbAccountType.supportedProviders(KbAccountType.ATLASSIAN)).toEqual([KbProvider.JIRA, KbProvider.CONFLUENCE]);
        });

        it("lets a Trello account connect to Trello", () => {
            expect(KbAccountType.supportedProviders(KbAccountType.TRELLO)).toEqual([KbProvider.TRELLO]);
        });

        it("supports no providers for an unknown type", () => {
            expect(KbAccountType.supportedProviders("other" as KbAccountType)).toEqual([]);
        });

        it("covers every provider with at least one account type", () => {
            for(const provider of KbProvider.values()) {
                const types = KbAccountType.values().filter((type) => {
                    return KbAccountType.supportedProviders(type).includes(provider);
                });

                expect(types.length).toBeGreaterThan(0);
            }
        });
    });
});
