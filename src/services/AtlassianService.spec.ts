import {describe, it, expect} from "@jest/globals";
import {AtlassianService} from "./AtlassianService";
import {AtlassianClient} from "../clients/AtlassianClient";
import {KbAccount} from "../makes/KbAccount";
import {KbAccountType} from "../types/KbAccountType";


describe("AtlassianService", () => {
    const service = new AtlassianService();
    const account = (extra: Partial<KbAccount.Params> = {}) => new KbAccount({
        name: "work",
        type: KbAccountType.ATLASSIAN,
        url: "https://acme.atlassian.net",
        login: "a@b.c",
        token: "secret",
        ...extra
    });

    describe("client", () => {
        it("creates a client from the account", () => {
            const client = service.client(account());

            expect(client).toBeInstanceOf(AtlassianClient);
            expect(client.baseUrl).toBe("https://acme.atlassian.net");
        });

        it.each([
            ["url", {url: undefined}],
            ["login", {login: undefined}],
            ["token", {token: undefined}]
        ])("refuses an account without %s", (_, extra) => {
            expect(() => service.client(account(extra as Partial<KbAccount.Params>))).toThrow("ws kb:login work");
        });
    });
});
