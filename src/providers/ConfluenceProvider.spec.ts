import {describe, it, expect, beforeEach} from "@jest/globals";
import {Writable} from "stream";
import {ConfluenceProvider} from "./ConfluenceProvider";
import {AtlassianClient} from "../clients/AtlassianClient";
import {KbAccount} from "../makes/KbAccount";
import {AtlassianService} from "../services/AtlassianService";
import {KbAccountType} from "../types/KbAccountType";


class FakeClient {
    public readonly baseUrl = "https://acme.atlassian.net";
    public requests: {path: string; query: Record<string, any>}[] = [];
    public downloads: {url: string; name: string}[] = [];
    public finals: Record<string, string> = {};
    public routes: Record<string, (query: Record<string, any>) => any> = {};

    public async get<T>(path: string, query: Record<string, any> = {}): Promise<T> {
        this.requests.push({path, query});

        const [pathname, search = ""] = path.split("?"),
              route = this.routes[pathname];

        if(!route) {
            throw new Error(`Unexpected request: ${path}`);
        }

        return route({...Object.fromEntries(new URLSearchParams(search)), ...query});
    }

    public async finalUrl(path: string): Promise<string> {
        return this.finals[path];
    }

    public async download(url: string, target: Writable, name: string): Promise<void> {
        this.downloads.push({url, name});

        await new Promise<void>((resolve) => target.end("data", resolve));
    }
}

const paragraph = (value: string) => ({type: "paragraph", content: [{type: "text", text: value}]});

const doc = (...content: any[]) => ({atlas_doc_format: {value: {type: "doc", content}}});

describe("ConfluenceProvider", () => {
    const api = "/wiki/api/v2";
    const account = new KbAccount({
        name: "work",
        type: KbAccountType.ATLASSIAN,
        url: "https://acme.atlassian.net",
        login: "a@b.c",
        token: "secret"
    });

    let client: FakeClient;
    let provider: ConfluenceProvider;

    const routePage = () => {
        client.routes[`${api}/pages/1`] = () => ({
            id: "1",
            title: "Release Guide",
            spaceId: "10",
            authorId: "u1",
            createdAt: "2026-01-01T10:00:00.000Z",
            version: {number: 3, createdAt: "2026-01-02T11:00:00.000Z"},
            body: doc(paragraph("Hello"), {type: "mediaSingle", content: [{type: "media", attrs: {id: "f1", alt: "shot.png"}}]}),
            _links: {base: "https://acme.atlassian.net/wiki", webui: "/spaces/KAN/pages/1/Release+Guide"}
        });
        client.routes[`${api}/spaces/10`] = () => ({key: "KAN", name: "Kanban"});
        client.routes[`${api}/pages/1/labels`] = () => ({results: [{name: "how-to"}]});
        client.routes[`${api}/pages/1/attachments`] = () => ({
            results: [{
                id: "att1",
                title: "shot.png",
                fileSize: 4,
                mediaType: "image/png",
                fileId: "f1",
                downloadLink: "/download/attachments/1/shot.png"
            }]
        });
        client.routes[`${api}/pages/1/footer-comments`] = () => ({
            results: [{id: "c1", version: {authorId: "u2", createdAt: "2026-01-03T09:00:00.000Z"}, body: doc(paragraph("Nice"))}]
        });
        client.routes[`${api}/pages/1/inline-comments`] = () => ({
            results: [{
                id: "c2",
                version: {authorId: "u1", createdAt: "2026-01-04T09:00:00.000Z"},
                properties: {inlineOriginalSelection: "Hello"},
                body: doc(paragraph("Reword"))
            }]
        });
        client.routes[`${api}/pages/1/children`] = () => ({results: [{id: "2", title: "Sub Page"}]});
        client.routes["/wiki/rest/api/user"] = (query) => {
            if(query.accountId === "u3") {
                throw new Error("Not found");
            }

            return {displayName: query.accountId === "u1" ? "Ann" : "Bob"};
        };
    };

    beforeEach(() => {
        client = new FakeClient();
        provider = new ConfluenceProvider(
            {client: () => client as unknown as AtlassianClient} as unknown as AtlassianService
        );
    });

    describe("list", () => {
        it("searches the pages the account has starred and returns their ids", async () => {
            client.routes["/wiki/rest/api/content/search"] = () => ({results: [{id: "1"}, {id: "2"}], _links: {}});

            const page = await provider.list(account);

            expect(page).toEqual({items: ["1", "2"], next: undefined});
            expect(client.requests).toHaveLength(1);
            expect(client.requests[0].query.cql).toContain("favourite = currentUser()");
            expect(client.requests[0].query.limit).toBe(50);
        });

        it("returns the next link as the cursor, inside the wiki context", async () => {
            client.routes["/wiki/rest/api/content/search"] = () => ({
                results: [{id: "1"}],
                _links: {next: "/rest/api/content/search?cursor=abc&limit=50"}
            });

            expect((await provider.list(account)).next).toBe("/wiki/rest/api/content/search?cursor=abc&limit=50");
        });

        it("keeps a next link that already has the wiki context", async () => {
            client.routes["/wiki/rest/api/content/search"] = () => ({
                results: [],
                _links: {next: "/wiki/rest/api/content/search?cursor=abc"}
            });

            expect((await provider.list(account)).next).toBe("/wiki/rest/api/content/search?cursor=abc");
        });

        it("requests the cursor as it is, without searching again", async () => {
            client.routes["/wiki/rest/api/content/search"] = () => ({results: [{id: "3"}], _links: {}});

            const page = await provider.list(account, {cursor: "/wiki/rest/api/content/search?cursor=abc&limit=50"});

            expect(page.items).toEqual(["3"]);
            expect(client.requests[0].path).toBe("/wiki/rest/api/content/search?cursor=abc&limit=50");
            expect(client.requests[0].query).toEqual({});
        });

        it("handles an empty result", async () => {
            client.routes["/wiki/rest/api/content/search"] = () => ({});

            expect(await provider.list(account)).toEqual({items: [], next: undefined});
        });
    });

    describe("fetch", () => {
        it("renders the page as a document named after its id and title", async () => {
            routePage();

            const document = await provider.fetch(account, "1");

            expect(document!.id).toBe("1");
            expect(document!.name).toBe("1-release-guide");
            expect(document!.content).toContain("# Release Guide");
            expect(document!.content).toContain("- **URL:** https://acme.atlassian.net/wiki/spaces/KAN/pages/1/Release+Guide");
            expect(document!.content).toContain("- **Space:** Kanban (KAN)");
            expect(document!.content).toContain("- **Author:** Ann");
            expect(document!.content).toContain("- **Created:** 2026-01-01 10:00");
            expect(document!.content).toContain("- **Version:** 3");
            expect(document!.content).toContain("- **Labels:** how-to");
            expect(document!.content).toContain("Hello\n\n![shot.png](attachments/shot.png)");
            expect(document!.content).toContain("- [Sub Page](https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=2)");
            expect(document!.content).toContain("- [shot.png](attachments/shot.png) (4 B)");
            expect(document!.content).toContain("### Bob — 2026-01-03 09:00\n\nNice");
            expect(document!.content).toContain("### Ann — 2026-01-04 09:00 (inline)\n\n> Hello\n\nReword");
        });

        it("accepts a page URL and a pageId link", async () => {
            routePage();

            await provider.fetch(account, "https://acme.atlassian.net/wiki/spaces/KAN/pages/1/Release+Guide");
            await provider.fetch(account, "https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=1");

            expect(client.requests.filter((item) => item.path === `${api}/pages/1`)).toHaveLength(2);
        });

        it("follows a short link to the page", async () => {
            routePage();
            client.finals["/wiki/x/AbC_d"] = "https://acme.atlassian.net/wiki/spaces/KAN/pages/1/Release+Guide";

            const document = await provider.fetch(account, "https://acme.atlassian.net/wiki/x/AbC_d");

            expect(document!.id).toBe("1");
        });

        it("rejects input without a page id", async () => {
            await expect(provider.fetch(account, "nothing here")).rejects.toThrow("Cannot find a Confluence page id");
            expect(client.requests).toEqual([]);
        });

        it("reads every page of a paginated collection", async () => {
            routePage();
            client.routes[`${api}/pages/1/labels`] = (query) => query.cursor
                ? {results: [{name: "second"}]}
                : {results: [{name: "first"}], _links: {next: `${api}/pages/1/labels?cursor=c2`}};

            const document = await provider.fetch(account, "1");

            expect(document!.content).toContain("- **Labels:** first, second");
            expect(client.requests.map((item) => item.path)).toContain(`${api}/pages/1/labels?cursor=c2`);
        });

        it("asks for each author once and falls back to the account id", async () => {
            routePage();
            client.routes[`${api}/pages/1/footer-comments`] = () => ({
                results: [
                    {id: "c1", version: {authorId: "u2", createdAt: "2026-01-03T09:00:00.000Z"}, body: doc(paragraph("a"))},
                    {id: "c2", version: {authorId: "u2", createdAt: "2026-01-03T10:00:00.000Z"}, body: doc(paragraph("b"))},
                    {id: "c3", version: {authorId: "u3", createdAt: "2026-01-03T11:00:00.000Z"}, body: doc(paragraph("c"))}
                ]
            });

            const document = await provider.fetch(account, "1");

            expect(client.requests.filter((item) => item.path === "/wiki/rest/api/user" && item.query.accountId === "u2")).toHaveLength(1);
            expect(document!.content).toContain("### u3 — 2026-01-03 11:00");
        });

        it("describes attachments and downloads them through the client", async () => {
            routePage();

            const document = await provider.fetch(account, "1");

            expect(document!.attachments).toHaveLength(1);
            expect(document!.attachments[0]).toMatchObject({name: "shot.png", size: 4});

            await document!.attachments[0].download(new Writable({
                write(_chunk, _, done) {
                    done();
                }
            }));

            expect(client.downloads).toEqual([{
                url: "https://acme.atlassian.net/wiki/download/attachments/1/shot.png",
                name: "shot.png"
            }]);
        });

        it("reads a body stored as a JSON string", async () => {
            routePage();
            client.routes[`${api}/pages/1`] = () => ({
                id: "1",
                title: "Plain",
                spaceId: "10",
                body: {atlas_doc_format: {value: JSON.stringify({type: "doc", content: [paragraph("From a string")]})}}
            });

            const document = await provider.fetch(account, "1");

            expect(document!.content).toContain("From a string");
        });
    });
});
