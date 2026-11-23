import {describe, it, expect, beforeEach, afterEach, jest} from "@jest/globals";
import {FileSystem, Project} from "@wocker/core";
import FS from "fs";
import OS from "os";
import Path from "path";
import {Writable} from "stream";
import {JiraProvider} from "./JiraProvider";
import {AtlassianClient} from "../clients/AtlassianClient";
import {KbAccount} from "../makes/KbAccount";
import {KbInstance} from "../makes/KbInstance";
import {KbAccountRepository} from "../repositories/KbAccountRepository";
import {KbInstanceRepository} from "../repositories/KbInstanceRepository";
import {AtlassianService} from "../services/AtlassianService";
import {KbConfigService} from "../services/KbConfigService";
import {KbService} from "../services/KbService";
import {KbAccountType} from "../types/KbAccountType";
import {KbProvider} from "../types/KbProvider";


class FakeClient {
    public readonly baseUrl = "https://acme.atlassian.net";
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

const paragraph = (value: string) => ({type: "paragraph", content: [{type: "text", text: value}]});

const rawIssue = (key = "PROJ-1") => ({
    key,
    fields: {
        summary: "Fix login",
        status: {name: "In Progress"},
        issuetype: {name: "Bug"},
        priority: {name: "High"},
        assignee: {displayName: "Kris"},
        reporter: {displayName: "Ann"},
        labels: ["auth"],
        created: "2026-01-01T10:00:00.000+0000",
        updated: "2026-01-02T11:00:00.000+0000",
        description: {
            type: "doc",
            content: [
                paragraph("Steps"),
                {type: "mediaSingle", content: [{type: "media", attrs: {id: "u1", alt: "shot.png"}}]}
            ]
        },
        attachment: [{
            id: 10,
            filename: "shot.png",
            size: 4,
            mimeType: "image/png",
            content: "https://acme.atlassian.net/rest/api/3/attachment/content/10"
        }],
        subtasks: [{key: "PROJ-2", fields: {summary: "Sub", status: {name: "To Do"}}}],
        issuelinks: [
            {
                type: {outward: "blocks", inward: "is blocked by"},
                outwardIssue: {key: "PROJ-3", fields: {summary: "Other", status: {name: "Done"}}}
            },
            {
                type: {outward: "blocks", inward: "is blocked by"},
                inwardIssue: {key: "PROJ-4", fields: {summary: "Dep", status: {name: "To Do"}}}
            }
        ]
    }
});

const comment = (id: number, body: string) => ({
    id,
    author: {displayName: "Ann"},
    created: "2026-01-02T12:00:00.000+0000",
    body: {type: "doc", content: [paragraph(body)]}
});

describe("JiraProvider", () => {
    let client: FakeClient;
    let provider: JiraProvider;
    const account = new KbAccount({
        name: "work",
        type: KbAccountType.ATLASSIAN,
        url: "https://acme.atlassian.net",
        login: "a@b.c",
        token: "secret"
    });

    const routeIssue = (key = "PROJ-1", comments = [comment(1, "Looks good")]) => {
        client.routes[`/rest/api/3/issue/${key}`] = () => rawIssue(key);
        client.routes[`/rest/api/3/issue/${key}/comment`] = (query) => ({
            comments: comments.slice(query.startAt, query.startAt + 2),
            total: comments.length
        });
    };

    beforeEach(() => {
        client = new FakeClient();
        provider = new JiraProvider(
            {client: () => client as unknown as AtlassianClient} as unknown as AtlassianService,
            {} as KbAccountRepository
        );
    });

    describe("list", () => {
        it("searches issues assigned to the account and returns their keys", async () => {
            client.routes["/rest/api/3/search/jql"] = () => ({
                issues: [{key: "PROJ-1"}, {key: "PROJ-2"}],
                nextPageToken: "t2"
            });

            const page = await provider.list(account);

            expect(page).toEqual({items: ["PROJ-1", "PROJ-2"], next: "t2"});
            expect(client.requests).toHaveLength(1);
            expect(client.requests[0].query.jql).toContain("assignee = currentUser()");
            expect(client.requests[0].query.fields).toBe("key");
            expect(client.requests[0].query).not.toHaveProperty("nextPageToken");
        });

        it("passes the cursor as the page token", async () => {
            client.routes["/rest/api/3/search/jql"] = () => ({issues: [{key: "PROJ-3"}], isLast: true});

            await provider.list(account, {cursor: "t2"});

            expect(client.requests[0].query.nextPageToken).toBe("t2");
        });

        it("has no next page on the last one", async () => {
            client.routes["/rest/api/3/search/jql"] = () => ({
                issues: [{key: "PROJ-3"}],
                isLast: true,
                nextPageToken: "ignored"
            });

            expect(await provider.list(account, {cursor: "t2"})).toEqual({items: ["PROJ-3"], next: undefined});
        });

        it("handles an empty result", async () => {
            client.routes["/rest/api/3/search/jql"] = () => ({isLast: true});

            expect(await provider.list(account)).toEqual({items: [], next: undefined});
        });
    });

    describe("fetch", () => {
        it("renders the issue as a document", async () => {
            routeIssue();

            const document = await provider.fetch(account, "PROJ-1");

            expect(document).not.toBeNull();
            expect(document!.id).toBe("PROJ-1");
            expect(document!.name).toBe("PROJ-1");
            expect(document!.content).toContain("# PROJ-1: Fix login");
            expect(document!.content).toContain("- **URL:** https://acme.atlassian.net/browse/PROJ-1");
            expect(document!.content).toContain("- **Created:** 2026-01-01 10:00");
            expect(document!.content).toContain("## Description\n\nSteps\n\n![shot.png](attachments/shot.png)");
            expect(document!.content).toContain("- PROJ-2 — Sub (To Do)");
            expect(document!.content).toContain("- blocks PROJ-3 — Other (Done)");
            expect(document!.content).toContain("- is blocked by PROJ-4 — Dep (To Do)");
            expect(document!.content).toContain("- [shot.png](attachments/shot.png) (4 B)");
            expect(document!.content).toContain("### Ann — 2026-01-02 12:00\n\nLooks good");
        });

        it("accepts an issue URL", async () => {
            routeIssue();

            await provider.fetch(account, "https://acme.atlassian.net/browse/proj-1?focusedCommentId=5");

            expect(client.requests[0].path).toBe("/rest/api/3/issue/PROJ-1");
        });

        it("rejects input without an issue key", async () => {
            await expect(provider.fetch(account, "nothing here")).rejects.toThrow("Cannot find an issue key");
            expect(client.requests).toEqual([]);
        });

        it("reads every page of comments", async () => {
            routeIssue("PROJ-1", [comment(1, "one"), comment(2, "two"), comment(3, "three")]);

            const document = await provider.fetch(account, "PROJ-1");

            expect(client.requests.filter((item) => item.path.endsWith("/comment")).map((item) => item.query.startAt)).toEqual([0, 2]);
            expect(document!.content).toContain("one");
            expect(document!.content).toContain("two");
            expect(document!.content).toContain("three");
        });

        it("describes attachments and downloads them through the client", async () => {
            routeIssue();

            const document = await provider.fetch(account, "PROJ-1");

            expect(document!.attachments).toHaveLength(1);
            expect(document!.attachments[0]).toMatchObject({name: "shot.png", size: 4});

            const chunks: Buffer[] = [];

            await document!.attachments[0].download(new Writable({
                write(chunk, _, done) {
                    chunks.push(chunk);
                    done();
                }
            }));

            expect(Buffer.concat(chunks).toString()).toBe("data");
            expect(client.downloads).toEqual([{
                url: "https://acme.atlassian.net/rest/api/3/attachment/content/10",
                name: "shot.png"
            }]);
        });

        it("gives colliding attachment names unique file names", async () => {
            client.routes["/rest/api/3/issue/PROJ-1"] = () => {
                const issue = rawIssue();

                issue.fields.attachment = [
                    {id: 1, filename: "a.txt", size: 1, mimeType: "text/plain", content: "u1"},
                    {id: 2, filename: "a.txt", size: 1, mimeType: "text/plain", content: "u2"},
                    {id: 3, filename: "../b.txt", size: 1, mimeType: "text/plain", content: "u3"}
                ];

                return issue;
            };
            client.routes["/rest/api/3/issue/PROJ-1/comment"] = () => ({comments: [], total: 0});

            const document = await provider.fetch(account, "PROJ-1");

            expect(document!.attachments.map((item) => item.name)).toEqual(["a.txt", "2_a.txt", ".._b.txt".replace(/^\.+/, "_")]);
        });
    });

    describe("with KbService.pull", () => {
        const originalIsTTY = process.stdin.isTTY;
        let root: string;
        let projectDir: string;
        let repository: KbAccountRepository;
        let instances: KbInstanceRepository;
        let service: KbService;
        let project: Project;

        beforeEach(async () => {
            root = FS.mkdtempSync(Path.join(OS.tmpdir(), "kb-jira-"));
            projectDir = Path.join(root, "project");
            FS.mkdirSync(projectDir);

            const meta: Record<string, string> = {
                "kb.dataPath": ".ai",
                "kb.instances": "work"
            };
            const configService = new KbConfigService({fs: new FileSystem(Path.join(root, "config"))} as any);

            repository = new KbAccountRepository(
                {get: async () => "secret", set: async () => {}} as any,
                configService
            );
            instances = new KbInstanceRepository(configService);
            service = new KbService({} as any, repository, instances, {} as any, provider, {} as any, {} as any);
            project = {
                name: "shop",
                path: projectDir,
                getMeta: (key: string) => meta[key],
                setMeta: (key: string, value: string) => { meta[key] = value; },
                save: jest.fn()
            } as unknown as Project;

            Object.defineProperty(process.stdin, "isTTY", {value: false, configurable: true});

            await repository.save(account);
            instances.save(new KbInstance({name: "work", provider: KbProvider.JIRA, account: "work"}));
        });

        afterEach(() => {
            Object.defineProperty(process.stdin, "isTTY", {value: originalIsTTY, configurable: true});
            FS.rmSync(root, {recursive: true, force: true});
        });

        it("pulls every page of assigned issues into the account directory", async () => {
            client.routes["/rest/api/3/search/jql"] = (query) => query.nextPageToken
                ? {issues: [{key: "PROJ-2"}], isLast: true}
                : {issues: [{key: "PROJ-1"}], nextPageToken: "t2"};
            routeIssue("PROJ-1");
            routeIssue("PROJ-2");

            const summary = await service.pull(project);

            expect(summary).toBe("work: 2 documents, attachments: 2 downloaded, 0 skipped");
            expect(FS.readFileSync(Path.join(projectDir, ".ai", "work", "PROJ-1", "PROJ-1.md"), "utf8")).toContain("# PROJ-1: Fix login");
            expect(FS.readFileSync(Path.join(projectDir, ".ai", "work", "PROJ-2", "attachments", "shot.png"), "utf8")).toBe("data");

            const second = await service.pull(project);

            expect(second).toBe("work: 2 documents, attachments: 0 downloaded, 2 skipped");
        });

        it("removes an issue that is no longer assigned with --clear", async () => {
            client.routes["/rest/api/3/search/jql"] = () => ({issues: [{key: "PROJ-1"}, {key: "PROJ-2"}], isLast: true});
            routeIssue("PROJ-1");
            routeIssue("PROJ-2");

            await service.pull(project);

            client.routes["/rest/api/3/search/jql"] = () => ({issues: [{key: "PROJ-1"}], isLast: true});

            await service.pull(project, undefined, true, true);

            expect(FS.existsSync(Path.join(projectDir, ".ai", "work", "PROJ-2"))).toBe(false);
            expect(FS.existsSync(Path.join(projectDir, ".ai", "work", "PROJ-1", "PROJ-1.md"))).toBe(true);
        });
    });
});
