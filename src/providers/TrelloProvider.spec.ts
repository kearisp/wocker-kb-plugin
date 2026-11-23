import {describe, it, expect, beforeEach} from "@jest/globals";
import {Writable} from "stream";
import {TrelloProvider} from "./TrelloProvider";
import {TrelloClient} from "../clients/TrelloClient";
import {KbAccount} from "../makes/KbAccount";
import {TrelloService} from "../services/TrelloService";
import {KbAccountType} from "../types/KbAccountType";


class FakeClient {
    public requests: {path: string; query: Record<string, any>}[] = [];
    public downloads: {url: string; name: string}[] = [];
    public routes: Record<string, (query: Record<string, any>) => any> = {};

    public async get<T>(path: string, query: Record<string, any> = {}): Promise<T> {
        this.requests.push({path, query});

        const route = this.routes[path];

        if(!route) {
            throw new Error(`Unexpected request: ${path}`);
        }

        return route(query);
    }

    public async download(url: string, target: Writable, name: string): Promise<void> {
        this.downloads.push({url, name});

        await new Promise<void>((resolve) => target.end("data", resolve));
    }
}

const ID = "5f1e9a0b2c3d4e5f6a7b8c9d";
const UPLOAD_ID = "5f1e9a0b2c3d4e5f6a7b8caa";

const rawCard = () => ({
    id: ID,
    shortLink: "AbCd1234",
    url: "https://trello.com/c/AbCd1234/1-fix-login",
    name: "Fix login",
    desc: `Steps\n\n![shot](https://trello.com/1/cards/${ID}/attachments/${UPLOAD_ID}/download/shot.png)`,
    due: "2026-11-01T09:00:00.000Z",
    dueComplete: false,
    dateLastActivity: "2026-10-20T12:00:00.000Z",
    closed: false,
    labels: [{name: "bug", color: "red"}, {name: "", color: "green"}],
    members: [{fullName: "Ann", username: "ann"}, {username: "bob"}],
    list: {name: "Doing"},
    board: {name: "Product"},
    attachments: [
        {
            id: UPLOAD_ID,
            isUpload: true,
            name: "shot.png",
            fileName: "shot.png",
            bytes: 4,
            mimeType: "image/png",
            url: `https://trello.com/1/cards/${ID}/attachments/${UPLOAD_ID}/download/shot.png`
        },
        {id: "a2", isUpload: false, name: "Design", url: "https://figma.test/file"}
    ],
    checklists: [
        {
            name: "QA",
            pos: 2,
            checkItems: [
                {name: "Firefox", pos: 2, state: "incomplete"},
                {name: "Chrome", pos: 1, state: "complete"}
            ]
        },
        {name: "Release", pos: 1, checkItems: []}
    ]
});

const action = (id: string, text: string) => ({
    id,
    date: "2026-10-21T10:00:00.000Z",
    data: {text},
    memberCreator: {fullName: "Ann"}
});

describe("TrelloProvider", () => {
    const account = new KbAccount({
        name: "boards",
        type: KbAccountType.TRELLO,
        login: "the-key",
        token: "the-token"
    });

    let client: FakeClient;
    let provider: TrelloProvider;

    const routeCard = (id = ID, actions: any[] = [action("x1", "On it")]) => {
        client.routes[`/1/cards/${id}`] = () => rawCard();
        client.routes[`/1/cards/${ID}/actions`] = () => actions;
    };

    beforeEach(() => {
        client = new FakeClient();
        provider = new TrelloProvider(
            {client: () => client as unknown as TrelloClient} as unknown as TrelloService
        );
    });

    describe("list", () => {
        it("returns the ids of the cards the account is a member of", async () => {
            client.routes["/1/members/me/cards"] = () => [{id: "c1"}, {id: "c2"}];

            const page = await provider.list(account);

            expect(page).toEqual({items: ["c1", "c2"]});
            expect(client.requests[0].query).toEqual({fields: "id"});
        });

        it("handles an account without cards", async () => {
            client.routes["/1/members/me/cards"] = () => [];

            expect(await provider.list(account)).toEqual({items: []});
        });
    });

    describe("fetch", () => {
        it("renders the card as a document named after its short link and title", async () => {
            routeCard();

            const document = await provider.fetch(account, ID);

            expect(document!.id).toBe(ID);
            expect(document!.name).toBe("AbCd1234-fix-login");
            expect(document!.content).toContain("# Fix login");
            expect(document!.content).toContain("- **Board:** Product");
            expect(document!.content).toContain("- **List:** Doing");
            expect(document!.content).toContain("- **Labels:** bug, green");
            expect(document!.content).toContain("- **Members:** Ann, bob");
            expect(document!.content).toContain("- **Due:** 2026-11-01 09:00");
            expect(document!.content).toContain("## Description\n\nSteps\n\n![shot](attachments/shot.png)");
            expect(document!.content).toContain("## Checklist: Release\n\n_empty_");
            expect(document!.content).toContain("## Checklist: QA\n\n- [x] Chrome\n- [ ] Firefox");
            expect(document!.content).toContain("- [Design](https://figma.test/file)");
            expect(document!.content).toContain("- [shot.png](attachments/shot.png) (4 B)");
            expect(document!.content).toContain("### Ann — 2026-10-21 10:00\n\nOn it");
        });

        it("asks for the card by the short link taken from its URL", async () => {
            routeCard("AbCd1234");

            await provider.fetch(account, "https://trello.com/c/AbCd1234/1-fix-login");

            expect(client.requests[0].path).toBe("/1/cards/AbCd1234");
            expect(client.requests[0].query).toMatchObject({attachments: "true", checklists: "all"});
        });

        it("rejects input that is not a card", async () => {
            await expect(provider.fetch(account, "nope")).rejects.toThrow("Cannot find a Trello card");
            expect(client.requests).toEqual([]);
        });

        it("lists the comments oldest first and reads every page of them", async () => {
            const actions = Array.from({length: 1000}, (_, index) => action(`a${index}`, `comment ${index}`));

            client.routes[`/1/cards/${ID}`] = () => rawCard();
            client.routes[`/1/cards/${ID}/actions`] = (query) => query.before ? [action("last", "the first one")] : actions;

            const document = await provider.fetch(account, ID);

            const requests = client.requests.filter((item) => item.path.endsWith("/actions"));

            expect(requests).toHaveLength(2);
            expect(requests[0].query).toMatchObject({filter: "commentCard", limit: 1000});
            expect(requests[1].query.before).toBe("a999");
            expect(document!.content.indexOf("the first one")).toBeLessThan(document!.content.indexOf("comment 999"));
        });

        it("downloads uploaded files through the client and leaves links out of the attachments", async () => {
            routeCard();

            const document = await provider.fetch(account, ID);

            expect(document!.attachments).toHaveLength(1);
            expect(document!.attachments[0]).toMatchObject({name: "shot.png", size: 4});

            await document!.attachments[0].download(new Writable({
                write(_chunk, _, done) {
                    done();
                }
            }));

            expect(client.downloads).toEqual([{
                url: `https://trello.com/1/cards/${ID}/attachments/${UPLOAD_ID}/download/shot.png`,
                name: "shot.png"
            }]);
        });
    });
});
