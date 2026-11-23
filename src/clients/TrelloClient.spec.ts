import {describe, it, expect} from "@jest/globals";
import {TrelloClient} from "./TrelloClient";


class Probe extends TrelloClient {
    public getHeaders() {
        return this.headers();
    }

    public getHint() {
        return this.loginHint;
    }

    public failure(status: number, path: string) {
        return this.describeFailure(status, path);
    }
}

describe("TrelloClient", () => {
    const client = new Probe({name: "boards", key: "the-key", token: "the-token"});

    it("talks to the Trello API", () => {
        expect(client.baseUrl).toBe("https://api.trello.com");
    });

    it("sends the key and the token in the authorization header, not in the url", async () => {
        const headers = await client.getHeaders();

        expect(headers.Authorization).toBe("OAuth oauth_consumer_key=\"the-key\", oauth_token=\"the-token\"");
        expect(headers.Accept).toBe("application/json");
    });

    it("points to the login command of the account", () => {
        expect(client.getHint()).toContain("ws kb:login boards");
        expect(client.failure(401, "/1/cards/x")).toContain("ws kb:login boards");
    });
});
