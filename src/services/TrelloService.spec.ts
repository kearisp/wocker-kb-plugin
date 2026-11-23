import {describe, it, expect} from "@jest/globals";
import {TrelloService} from "./TrelloService";
import {TrelloClient} from "../clients/TrelloClient";
import {KbAccount} from "../makes/KbAccount";
import {KbAccountType} from "../types/KbAccountType";


describe("TrelloService", () => {
    const service = new TrelloService();
    const account = (extra: Partial<KbAccount.Params> = {}) => new KbAccount({
        name: "boards",
        type: KbAccountType.TRELLO,
        login: "the-key",
        token: "the-token",
        ...extra
    });

    describe("client", () => {
        it("creates a client from the account", () => {
            const client = service.client(account());

            expect(client).toBeInstanceOf(TrelloClient);
            expect(client.baseUrl).toBe("https://api.trello.com");
        });

        it.each([
            ["API key", {login: undefined}],
            ["token", {token: undefined}]
        ])("refuses an account without the %s", (_, extra) => {
            expect(() => service.client(account(extra as Partial<KbAccount.Params>))).toThrow("ws kb:login boards");
        });
    });
});
