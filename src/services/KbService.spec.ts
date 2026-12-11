import {describe, it, expect, beforeEach, afterEach, jest} from "@jest/globals";
import {FileSystem, Project} from "@wocker/core";
import {promptConfirm, promptInput, promptSelect} from "@wocker/prompts";
import FS from "fs";
import OS from "os";
import Path from "path";
import {Writable} from "stream";
import {KbService} from "./KbService";
import {AuthService} from "./AuthService";
import {KbConfigService} from "./KbConfigService";
import {KbAccountRepository} from "../repositories/KbAccountRepository";
import {KbInstanceRepository} from "../repositories/KbInstanceRepository";
import {KbAccount} from "../makes/KbAccount";
import {KbInstance} from "../makes/KbInstance";
import {KbAccountType} from "../types/KbAccountType";
import {KbProvider} from "../types/KbProvider";
import {KbProviderContract} from "../types/KbProviderContract";
import {NEW_ACCOUNT_OPTION} from "../env";


jest.mock("@wocker/prompts", () => ({
    ...(jest.requireActual("@wocker/prompts") as object),
    promptConfirm: jest.fn(),
    promptInput: jest.fn(),
    promptSelect: jest.fn(),
    promptPath: jest.fn()
}));


type Source = {
    pages: Record<string, KbProviderContract.Page>;
    documents: Record<string, KbProviderContract.Document | Error | null>;
    listErrors: string[];
};

class FakeProvider extends KbProviderContract {
    public sources: Record<string, Source> = {};
    public fetched: string[] = [];

    public async list(account: KbAccount, params: KbProviderContract.ListParams = {}): Promise<KbProviderContract.Page> {
        const source = this.sources[account.name],
              cursor = params.cursor || "";

        if(source.listErrors.includes(cursor)) {
            throw new Error("list failed");
        }

        return source.pages[cursor];
    }

    public async fetch(account: KbAccount, page: string): Promise<KbProviderContract.Document | null> {
        this.fetched.push(`${account.name}:${page}`);

        const document = this.sources[account.name].documents[page];

        if(document instanceof Error) {
            throw document;
        }

        return document || null;
    }
}

class FakeAuthService extends AuthService {
    public calls: {params: Partial<KbAccount.Params>; account?: KbAccount}[] = [];

    protected async authorize(type: KbAccountType, params: Partial<KbAccount.Params>, account?: KbAccount): Promise<KbAccount> {
        this.calls.push({params, account});

        return new KbAccount({
            name: params.name || account?.name,
            type,
            url: params.url || account?.url || "https://acme.atlassian.net",
            login: params.login || account?.login || "a@b.c",
            token: params.token || account?.token || "token"
        });
    }
}

const file = (name: string, size: number, fail = false): KbProviderContract.Attachment => ({
    name,
    size,
    download: async (target: Writable) => {
        if(fail) {
            throw new Error("boom");
        }

        await new Promise<void>((resolve) => target.end("x".repeat(size), resolve));
    }
});

const doc = (id: string, name = id, attachments: KbProviderContract.Attachment[] = []): KbProviderContract.Document => ({
    id,
    name,
    content: `# ${name}\n`,
    attachments
});

const source = (ids: string[], documents: Source["documents"] = {}): Source => {
    const all: Source["documents"] = {};

    for(const id of ids) {
        all[id] = doc(id);
    }

    return {
        pages: {"": {items: ids}},
        documents: {...all, ...documents},
        listErrors: []
    };
};

const failure = async (promise: Promise<unknown>): Promise<string> => {
    try {
        await promise;
    }
    catch(err) {
        return (err as Error).message;
    }

    throw new Error("Expected the promise to reject");
};

describe("KbService", () => {
    const confirm = promptConfirm as unknown as jest.Mock<(options: any) => Promise<boolean>>;
    const input = promptInput as unknown as jest.Mock<(options: any) => Promise<string>>;
    const select = promptSelect as unknown as jest.Mock<(options: any) => Promise<string>>;
    const originalIsTTY = process.stdin.isTTY;
    const unexpectedPrompt = async () => {
        throw new Error("Unexpected prompt");
    };

    let root: string;
    let projectDir: string;
    let configDir: string;
    let meta: Record<string, string>;
    let secrets: Map<string, string>;
    let provider: FakeProvider;
    let auth: FakeAuthService;
    let accounts: KbAccountRepository;
    let instances: KbInstanceRepository;
    let service: KbService;
    let project: Project;
    let info: ReturnType<typeof spyInfo>;

    const spyInfo = () => jest.spyOn(console, "info").mockImplementation(() => {});

    const setTTY = (value: boolean) => {
        Object.defineProperty(process.stdin, "isTTY", {value, configurable: true});
    };

    const makeService = () => {
        const configService = new KbConfigService({fs: new FileSystem(configDir)} as any),
              accountRepository = new KbAccountRepository({
                  get: async (key: string) => secrets.get(key),
                  set: async (key: string, value: string) => { secrets.set(key, value); }
              } as any, configService),
              instanceRepository = new KbInstanceRepository(configService),
              authService = new FakeAuthService(accountRepository);

        return {
            accountRepository,
            instanceRepository,
            authService,
            kbService: new KbService({} as any, accountRepository, instanceRepository, authService, provider as any, {} as any, {} as any)
        };
    };

    const addAccount = (name: string, extra: Partial<KbAccount.Params> = {}) => {
        return accounts.save(new KbAccount({
            name,
            type: KbAccountType.ATLASSIAN,
            url: "https://acme.atlassian.net",
            login: "a@b.c",
            token: "token",
            ...extra
        }));
    };

    const addInstance = (name: string, account = name) => {
        instances.save(new KbInstance({name, provider: KbProvider.JIRA, account}));
    };

    const addSource = async (name: string, data: Source) => {
        provider.sources[name] = data;

        await addAccount(name);
        addInstance(name);
    };

    const path = (...parts: string[]) => Path.join(projectDir, ".ai", ...parts);
    const exists = (...parts: string[]) => FS.existsSync(path(...parts));
    const read = (...parts: string[]) => FS.readFileSync(path(...parts), "utf8");
    const manifest = (instance: string) => JSON.parse(read(instance, ".pull.json")).documents;

    beforeEach(() => {
        root = FS.mkdtempSync(Path.join(OS.tmpdir(), "kb-service-"));
        projectDir = Path.join(root, "project");
        configDir = Path.join(root, "config");
        FS.mkdirSync(projectDir);

        meta = {
            "kb.dataPath": ".ai",
            "kb.instances": "work"
        };
        secrets = new Map();
        provider = new FakeProvider();

        const made = makeService();

        auth = made.authService;
        accounts = made.accountRepository;
        instances = made.instanceRepository;
        service = made.kbService;
        project = {
            name: "shop",
            path: projectDir,
            getMeta: (key: string) => meta[key],
            setMeta: (key: string, value: string) => { meta[key] = value; },
            save: jest.fn()
        } as unknown as Project;

        confirm.mockReset();
        input.mockReset();
        select.mockReset();
        confirm.mockImplementation(unexpectedPrompt);
        input.mockImplementation(unexpectedPrompt);
        select.mockImplementation(unexpectedPrompt);
        info = spyInfo();
        setTTY(false);
    });

    afterEach(() => {
        info.mockRestore();
        setTTY(originalIsTTY);
        FS.rmSync(root, {recursive: true, force: true});
    });

    describe("create", () => {
        it("creates an instance for an existing account without prompts", async () => {
            await addAccount("acme");

            const message = await service.create({name: "work-jira", provider: KbProvider.JIRA, account: "acme"});

            expect(instances.get("work-jira")).toMatchObject({name: "work-jira", provider: "jira", account: "acme"});
            expect(message).toContain("Created instance \"work-jira\"");
            expect(message).toContain("ws kb:link work-jira");
            expect(input).not.toHaveBeenCalled();
            expect(select).not.toHaveBeenCalled();
            expect(auth.calls).toEqual([]);
        });

        it("creates the account when the given one does not exist", async () => {
            await service.create({name: "work-jira", provider: KbProvider.JIRA, account: "acme"});

            expect(auth.calls[0].params).toMatchObject({name: "acme", type: "atlassian"});
            expect(accounts.has("acme")).toBe(true);
            expect(instances.get("work-jira")!.account).toBe("acme");
            expect(input).not.toHaveBeenCalled();
        });

        it("refuses an account of another type and saves nothing", async () => {
            await addAccount("acme", {type: "other" as KbAccountType});

            const message = await failure(service.create({name: "work-jira", provider: KbProvider.JIRA, account: "acme"}));

            expect(message).toContain("is of the \"other\" type, which does not support the \"jira\" provider");
            expect(instances.has("work-jira")).toBe(false);
        });

        it("reports a malformed or taken name and asks for another one", async () => {
            await addAccount("acme");
            addInstance("taken", "acme");
            input.mockResolvedValueOnce("first").mockResolvedValueOnce("second");

            await service.create({name: "bad name", provider: KbProvider.JIRA, account: "acme"});
            await service.create({name: "taken", provider: KbProvider.JIRA, account: "acme"});

            expect(info).toHaveBeenCalledWith(expect.stringContaining("Name can contain only"));
            expect(info).toHaveBeenCalledWith("Instance \"taken\" already exists");
            expect(instances.has("first")).toBe(true);
            expect(instances.has("second")).toBe(true);
        });

        it("validates the name it asks for", async () => {
            await addAccount("acme");
            addInstance("taken", "acme");
            input.mockResolvedValueOnce("fresh");

            await service.create({provider: KbProvider.JIRA, account: "acme"});

            const {message, validate} = input.mock.calls[0][0];

            expect(message).toBe("Instance name");
            expect(validate("taken")).toContain("already exists");
            expect(validate("..")).not.toBe(true);
            expect(validate("fresh")).toContain("already exists");
            expect(validate("another")).toBe(true);
        });

        it("reports an unknown provider and asks for it", async () => {
            await addAccount("acme");
            select.mockResolvedValueOnce(KbProvider.CONFLUENCE);

            await service.create({name: "wiki", provider: "nope" as KbProvider, account: "acme"});

            expect(info).toHaveBeenCalledWith("Knowledgebase provider \"nope\" not found");
            expect(select.mock.calls[0][0].options.map((item: any) => item.value)).toEqual(["jira", "confluence", "trello"]);
            expect(instances.get("wiki")!.provider).toBe("confluence");
        });

        it("asks for the provider when none is given", async () => {
            await addAccount("acme");
            select.mockResolvedValueOnce(KbProvider.JIRA);

            await service.create({name: "work-jira", account: "acme"});

            expect(instances.get("work-jira")!.provider).toBe("jira");
        });

        it("lets Jira and Confluence instances share an Atlassian account", async () => {
            await addAccount("acme");

            await service.create({name: "tasks", provider: KbProvider.JIRA, account: "acme"});
            await service.create({name: "wiki", provider: KbProvider.CONFLUENCE, account: "acme"});

            expect(instances.get("tasks")).toMatchObject({provider: "jira", account: "acme"});
            expect(instances.get("wiki")).toMatchObject({provider: "confluence", account: "acme"});
        });

        it("uses a Trello account for Trello and refuses an Atlassian one", async () => {
            await addAccount("acme");
            await addAccount("boards", {type: KbAccountType.TRELLO, login: "key"});

            await service.create({name: "kanban", provider: KbProvider.TRELLO, account: "boards"});

            expect(instances.get("kanban")).toMatchObject({provider: "trello", account: "boards"});
            expect(await failure(service.create({name: "other", provider: KbProvider.TRELLO, account: "acme"})))
                .toContain("does not support the \"trello\" provider");
            expect(instances.has("other")).toBe(false);
        });

        it("offers only the accounts the provider can use, and takes the chosen one", async () => {
            await addAccount("acme");
            await addAccount("other", {type: "other" as KbAccountType});
            select.mockResolvedValueOnce("acme");

            await service.create({name: "work-jira", provider: KbProvider.JIRA});

            expect(select.mock.calls[0][0].options.map((item: any) => item.value)).toEqual(["acme", NEW_ACCOUNT_OPTION]);
            expect(instances.get("work-jira")!.account).toBe("acme");
            expect(auth.calls).toEqual([]);
        });

        it("creates a new account when asked to", async () => {
            await addAccount("acme");
            select.mockResolvedValueOnce(NEW_ACCOUNT_OPTION);
            input.mockResolvedValueOnce("home");

            await service.create({name: "home-jira", provider: KbProvider.JIRA});

            expect(auth.calls[0].params.name).toBe("home");
            expect(instances.get("home-jira")!.account).toBe("home");
            expect(accounts.has("acme")).toBe(true);
            expect(accounts.has("home")).toBe(true);
        });

        it("goes straight to a new account when no account fits", async () => {
            await addAccount("other", {type: "other" as KbAccountType});
            input.mockResolvedValueOnce("acme");

            await service.create({name: "work-jira", provider: KbProvider.JIRA});

            expect(select).not.toHaveBeenCalled();
            expect(instances.get("work-jira")!.account).toBe("acme");
        });

        it("lets several instances share one account", async () => {
            await addAccount("acme");

            await service.create({name: "mine", provider: KbProvider.JIRA, account: "acme"});
            await service.create({name: "team", provider: KbProvider.JIRA, account: "acme"});

            expect(instances.list({account: "acme"}).map((instance) => instance.name)).toEqual(["mine", "team"]);
        });

        it("keeps both the new account and the instance in the config file", async () => {
            input.mockResolvedValueOnce("acme");

            await service.create({name: "work-jira", provider: KbProvider.JIRA});

            const fresh = makeService();

            expect(fresh.accountRepository.has("acme")).toBe(true);
            expect(fresh.instanceRepository.has("work-jira")).toBe(true);
        });
    });

    describe("link", () => {
        beforeEach(() => {
            meta = {};
        });

        it("needs an instance", async () => {
            expect(await failure(service.link(project, {path: ".ai"}))).toContain("No instances found");
        });

        it("links the only instance and stores the directory", async () => {
            await addSource("work", source([]));

            const message = await service.link(project, {path: "docs/kb"});

            expect(meta["kb.instances"]).toBe("work");
            expect(meta["kb.dataPath"]).toBe("docs/kb");
            expect(project.save).toHaveBeenCalledTimes(1);
            expect(message).toBe(`Linked instance "work" to project "shop", files go to ${Path.join("docs/kb", "work")}`);
            expect(select).not.toHaveBeenCalled();
        });

        it("is idempotent and appends other instances", async () => {
            await addSource("work", source([]));
            await addSource("home", source([]));

            await service.link(project, {instance: "work", path: "docs/kb"});
            await service.link(project, {instance: "work", path: "docs/kb"});

            expect(meta["kb.instances"]).toBe("work");

            await service.link(project, {instance: "home", path: "docs/kb"});

            expect(meta["kb.instances"]).toBe("work,home");
            expect(service.getLinkedInstances(project)).toEqual(["work", "home"]);
        });

        it("stores an absolute path inside the project as a relative one", async () => {
            await addSource("work", source([]));

            await service.link(project, {instance: "work", path: Path.join(projectDir, "other")});

            expect(meta["kb.dataPath"]).toBe("other");
        });

        it("rejects a directory outside of the project and keeps the meta", async () => {
            await addSource("work", source([]));
            meta["kb.dataPath"] = "other";

            expect(await failure(service.link(project, {instance: "work", path: "../escape"}))).toContain("outside of the project");
            expect(await failure(service.link(project, {instance: "work", path: "/etc"}))).toContain("outside of the project");
            expect(meta["kb.dataPath"]).toBe("other");
            expect(meta["kb.instances"]).toBeUndefined();
        });

        it("allows the project root", async () => {
            await addSource("work", source([]));

            await service.link(project, {instance: "work", path: "."});

            expect(meta["kb.dataPath"]).toBe(".");
        });

        it("asks which instance to link when the name is unknown", async () => {
            await addSource("work", source([]));
            await addSource("home", source([]));
            select.mockResolvedValueOnce("home");

            await service.link(project, {instance: "nope", path: ".ai"});

            expect(info).toHaveBeenCalledWith("Instance \"nope\" not found");
            expect(select.mock.calls[0][0].options.map((item: any) => item.value)).toEqual(["work", "home"]);
            expect(meta["kb.instances"]).toBe("home");
        });
    });

    describe("list", () => {
        it("shows the instances with their provider and account", async () => {
            await addAccount("acme");
            addInstance("work-jira", "acme");

            const result = await service.list();

            expect(result).toContain("work-jira");
            expect(result).toContain("Jira");
            expect(result).toContain("acme");
        });

        it("does not show the accounts", async () => {
            await addAccount("acme", {login: "me@x.io"});
            addInstance("work-jira", "acme");

            expect(await service.list()).not.toContain("me@x.io");
        });
    });

    describe("listAccounts", () => {
        it("shows the accounts with their type and login", async () => {
            await addAccount("acme", {login: "me@x.io"});

            const result = await service.listAccounts();

            expect(result).toContain("acme");
            expect(result).toContain("Atlassian");
            expect(result).toContain("me@x.io");
        });

        it("does not show the instances", async () => {
            await addAccount("acme");
            addInstance("work-jira", "acme");

            expect(await service.listAccounts()).not.toContain("work-jira");
        });
    });

    describe("getInstanceNames", () => {
        it("lists every instance", async () => {
            await addSource("work", source([]));
            await addSource("home", source([]));

            expect(service.getInstanceNames()).toEqual(["work", "home"]);
        });
    });

    describe("fetch", () => {
        it("saves the page and its attachments under the instance directory", async () => {
            await addSource("work", source([], {
                "PROJ-1": doc("PROJ-1", "PROJ-1", [file("shot.png", 3)])
            }));

            const result = await service.fetch(project, "work", "PROJ-1");

            expect(result).toBe([
                `Saved ${Path.join(".ai", "work", "PROJ-1", "PROJ-1.md")}`,
                "Attachments: 1 downloaded, 0 skipped, 0 failed"
            ].join("\n"));
            expect(read("work", "PROJ-1", "PROJ-1.md")).toBe("# PROJ-1\n");
            expect(exists("work", "PROJ-1", "attachments", "shot.png")).toBe(true);
            expect(provider.fetched).toEqual(["work:PROJ-1"]);
        });

        it("skips attachments that are already there", async () => {
            await addSource("work", source([], {
                "PROJ-1": doc("PROJ-1", "PROJ-1", [file("shot.png", 3)])
            }));

            await service.fetch(project, "work", "PROJ-1");

            expect(await service.fetch(project, "work", "PROJ-1")).toContain("Attachments: 0 downloaded, 1 skipped, 0 failed");
        });

        it("keeps the page out of the pull manifest, so --clear never removes it", async () => {
            await addSource("work", source(["A"], {B: doc("B")}));
            await service.pull(project);
            await service.fetch(project, "work", "B");

            expect(manifest("work")).toEqual([{id: "A", name: "A"}]);

            await service.pull(project, undefined, true, true);

            expect(exists("work", "B", "B.md")).toBe(true);
        });

        it("uses the only linked instance when none is given", async () => {
            await addSource("work", source([], {A: doc("A")}));

            await service.fetch(project, undefined, "A");

            expect(exists("work", "A", "A.md")).toBe(true);
            expect(select).not.toHaveBeenCalled();
        });

        it("asks which linked instance to use when there are several", async () => {
            await addSource("work", source([], {B: doc("B")}));
            await addSource("home", source([], {B: doc("B")}));
            meta["kb.instances"] = "work,home";
            setTTY(true);
            select.mockResolvedValueOnce("home");

            await service.fetch(project, undefined, "B");

            const options = select.mock.calls[0][0].options;

            expect(options.map((item: any) => item.value)).toEqual(["work", "home"]);
            expect(options[0].label).toContain("Jira");
            expect(exists("home", "B", "B.md")).toBe(true);
            expect(exists("work")).toBe(false);
        });

        it("needs the instance name when several are linked and there is no terminal", async () => {
            await addSource("work", source([], {B: doc("B")}));
            await addSource("home", source([], {B: doc("B")}));
            meta["kb.instances"] = "work,home";

            expect(await failure(service.fetch(project, undefined, "B"))).toContain("Pass the instance name");
        });

        it("asks for the page when it is missing", async () => {
            await addSource("work", source([], {A: doc("A")}));
            setTTY(true);
            input.mockResolvedValueOnce("A");

            await service.fetch(project, "work");

            expect(input.mock.calls[0][0].message).toBe("Page key or URL");
            expect(exists("work", "A", "A.md")).toBe(true);
        });

        it("needs the page when there is no terminal", async () => {
            await addSource("work", source([]));

            expect(await failure(service.fetch(project, "work"))).toContain("Page is required");
            expect(input).not.toHaveBeenCalled();
        });

        it("requires a linked instance", async () => {
            await addSource("home", source([], {A: doc("A")}));

            expect(await failure(service.fetch(project, "home", "A"))).toContain("not linked");

            meta["kb.instances"] = "";

            expect(await failure(service.fetch(project, undefined, "A"))).toContain("No instances are linked");
        });

        it("requires the data directory to be set", async () => {
            await addSource("work", source([], {A: doc("A")}));
            delete meta["kb.dataPath"];

            expect(await failure(service.fetch(project, "work", "A"))).toContain("ws kb:link");
        });

        it("reports an account of a type the provider cannot use", async () => {
            provider.sources.work = source([], {A: doc("A")});
            await addAccount("work", {type: "other" as KbAccountType});
            addInstance("work");

            expect(await failure(service.fetch(project, "work", "A"))).toContain("which does not support the \"jira\" provider");
            expect(provider.fetched).toEqual([]);
        });

        it("reports a page that does not exist and writes nothing", async () => {
            await addSource("work", source([]));

            expect(await failure(service.fetch(project, "work", "NOPE"))).toBe("Page \"NOPE\" not found");
            expect(exists("work")).toBe(false);
        });

        it("passes on the provider's error", async () => {
            await addSource("work", source([], {A: new Error("boom")}));

            expect(await failure(service.fetch(project, "work", "A"))).toBe("boom");
        });

        it("reports a failed attachment but keeps the page", async () => {
            await addSource("work", source([], {
                A: doc("A", "A", [file("bad.png", 3, true)])
            }));

            const message = await failure(service.fetch(project, "work", "A"));

            expect(message).toContain("Attachments: 0 downloaded, 0 skipped, 1 failed");
            expect(message).toContain("bad.png: boom");
            expect(exists("work", "A", "A.md")).toBe(true);
            expect(exists("work", "A", "attachments", "bad.png")).toBe(false);
        });

        it("refuses a name that would leave the instance directory", async () => {
            await addSource("work", source([], {A: doc("A", "../x")}));

            expect(await failure(service.fetch(project, "work", "A"))).toContain("cannot be used as a directory name");
            expect(exists("x")).toBe(false);
            expect(exists("work")).toBe(false);
        });

        it("does not overwrite the directory of another pulled document", async () => {
            await addSource("work", source(["1"], {
                "1": {...doc("1", "same"), content: "first"},
                "2": {...doc("2", "same"), content: "second"}
            }));
            await service.pull(project);

            expect(await failure(service.fetch(project, "work", "2"))).toContain("belongs to another document");
            expect(read("work", "same", "same.md")).toBe("first");
        });
    });

    describe("pull", () => {
        const pulled = (...parts: string[]) => path(...parts);

        describe("setup errors", () => {
            it("requires linked instances", async () => {
                meta["kb.instances"] = "";

                expect(await failure(service.pull(project))).toContain("No instances are linked");
            });

            it("rejects an instance that is not linked", async () => {
                await addSource("home", source(["A"]));

                expect(await failure(service.pull(project, "home"))).toContain("not linked");
                expect(exists("home")).toBe(false);
            });

            it("requires the data directory to be set", async () => {
                delete meta["kb.dataPath"];

                expect(await failure(service.pull(project))).toContain("ws kb:link");
            });

            it("rejects a data directory outside of the project", async () => {
                meta["kb.dataPath"] = "../outside";

                expect(await failure(service.pull(project))).toContain("outside of the project");
            });

            it("reports a linked instance that no longer exists and still pulls the others", async () => {
                await addSource("work", source(["A"]));
                meta["kb.instances"] = "ghost,work";

                const message = await failure(service.pull(project));

                expect(message).toContain("Instance \"ghost\" is linked to the project but does not exist");
                expect(message).toContain("work: 1 documents");
                expect(exists("work", "A", "A.md")).toBe(true);
            });

            it("reports an instance whose account no longer exists", async () => {
                addInstance("work", "gone");

                expect(await failure(service.pull(project))).toContain("Account \"gone\" of instance \"work\" does not exist");
            });

            it("refuses an account of a type the provider cannot use", async () => {
                provider.sources.work = source(["A"]);
                await addAccount("work", {type: "other" as KbAccountType});
                addInstance("work");

                const message = await failure(service.pull(project));

                expect(message).toContain("is of the \"other\" type, which does not support the \"jira\" provider");
                expect(exists("work")).toBe(false);
            });

            it("refuses an instance name that is not a directory name", async () => {
                provider.sources.acme = source(["PROJ-1"]);
                await addAccount("acme");
                addInstance("..", "acme");
                meta["kb.instances"] = "..";

                expect(await failure(service.pull(project))).toContain("cannot be used as a directory name");
                expect(FS.existsSync(Path.join(projectDir, "PROJ-1"))).toBe(false);
            });
        });

        describe("writing", () => {
            it("stores documents and attachments under the instance directory", async () => {
                await addSource("work", source(["PROJ-1", "PROJ-2"], {
                    "PROJ-1": doc("PROJ-1", "PROJ-1", [file("shot.png", 3)])
                }));

                const summary = await service.pull(project);

                expect(summary).toBe("work: 2 documents, attachments: 1 downloaded, 0 skipped");
                expect(read("work", "PROJ-1", "PROJ-1.md")).toBe("# PROJ-1\n");
                expect(read("work", "PROJ-2", "PROJ-2.md")).toBe("# PROJ-2\n");
                expect(FS.readdirSync(pulled("work", "PROJ-1", "attachments"))).toEqual(["shot.png"]);
                expect(manifest("work")).toEqual([
                    {id: "PROJ-1", name: "PROJ-1"},
                    {id: "PROJ-2", name: "PROJ-2"}
                ]);
            });

            it("is idempotent", async () => {
                await addSource("work", source(["PROJ-1"], {
                    "PROJ-1": doc("PROJ-1", "PROJ-1", [file("shot.png", 3)])
                }));

                await service.pull(project);

                const summary = await service.pull(project);

                expect(summary).toBe("work: 1 documents, attachments: 0 downloaded, 1 skipped");
                expect(manifest("work")).toHaveLength(1);
            });

            it("pulls only the requested instance", async () => {
                await addSource("work", source(["A"]));
                await addSource("home", source(["B"]));
                meta["kb.instances"] = "work,home";

                await service.pull(project, "home");

                expect(exists("home", "B", "B.md")).toBe(true);
                expect(exists("work")).toBe(false);
            });

            it("keeps instances with the same document names apart", async () => {
                await addSource("work", {...source(["A"]), documents: {A: {...doc("A"), content: "work"}}});
                await addSource("home", {...source(["A"]), documents: {A: {...doc("A"), content: "home"}}});
                meta["kb.instances"] = "work,home";

                await service.pull(project);

                expect(read("work", "A", "A.md")).toBe("work");
                expect(read("home", "A", "A.md")).toBe("home");
            });

            it("keeps instances of one account apart", async () => {
                provider.sources.acme = source(["A"]);
                await addAccount("acme");
                addInstance("mine", "acme");
                addInstance("team", "acme");
                meta["kb.instances"] = "mine,team";

                await service.pull(project);

                expect(exists("mine", "A", "A.md")).toBe(true);
                expect(exists("team", "A", "A.md")).toBe(true);

                provider.sources.acme = source([]);
                await service.pull(project, "mine", true, true);

                expect(exists("mine", "A")).toBe(false);
                expect(exists("team", "A", "A.md")).toBe(true);
            });

            it("keeps going when one instance fails", async () => {
                await addSource("work", {...source(["A"]), listErrors: [""]});
                await addSource("home", source(["B"]));
                meta["kb.instances"] = "work,home";

                const message = await failure(service.pull(project));

                expect(message).toContain("work: listing failed: list failed");
                expect(message).toContain("home: 1 documents");
                expect(exists("home", "B", "B.md")).toBe(true);
            });
        });

        describe("pagination", () => {
            it("follows cursors and fetches a repeated id once", async () => {
                await addSource("work", {
                    pages: {
                        "": {items: ["A", "B"], next: "p2"},
                        "p2": {items: ["B", "C"]}
                    },
                    documents: {A: doc("A"), B: doc("B"), C: doc("C")},
                    listErrors: []
                });

                const summary = await service.pull(project);

                expect(summary).toContain("work: 3 documents");
                expect(provider.fetched).toEqual(["work:A", "work:B", "work:C"]);
            });

            it("stops when the provider repeats a cursor, keeping what was pulled", async () => {
                await addSource("work", {
                    pages: {
                        "": {items: ["A"], next: "p2"},
                        "p2": {items: ["B"], next: "p2"}
                    },
                    documents: {A: doc("A"), B: doc("B")},
                    listErrors: []
                });

                const message = await failure(service.pull(project));

                expect(message).toContain("returned the cursor \"p2\" twice");
                expect(exists("work", "A", "A.md")).toBe(true);
                expect(exists("work", "B", "B.md")).toBe(true);
            });
        });

        describe("document failures", () => {
            it("reports a document that is not found", async () => {
                await addSource("work", source(["A", "B"], {B: null}));

                const message = await failure(service.pull(project));

                expect(message).toContain("work: B: not found");
                expect(exists("work", "A", "A.md")).toBe(true);
            });

            it("refuses a name that would leave the instance directory", async () => {
                await addSource("work", source(["1"], {"1": doc("1", "../x")}));

                const message = await failure(service.pull(project));

                expect(message).toContain("cannot be used as a directory name");
                expect(exists("x")).toBe(false);
                expect(exists("work", "x")).toBe(false);
            });

            it("refuses two documents with the same name", async () => {
                await addSource("work", source(["1", "2"], {
                    "1": {...doc("1", "same"), content: "first"},
                    "2": {...doc("2", "same"), content: "second"}
                }));

                const message = await failure(service.pull(project));

                expect(message).toContain("name \"same\" is already used by \"1\"");
                expect(read("work", "same", "same.md")).toBe("first");
            });

            it("reports a failed attachment but keeps the document", async () => {
                await addSource("work", source(["A"], {
                    A: doc("A", "A", [file("bad.png", 3, true)])
                }));

                const message = await failure(service.pull(project));

                expect(message).toContain("work: A: bad.png: boom");
                expect(exists("work", "A", "A.md")).toBe(true);
                expect(exists("work", "A", "attachments", "bad.png")).toBe(false);
                expect(manifest("work")).toEqual([{id: "A", name: "A"}]);
            });
        });

        describe("--clear", () => {
            it("removes documents that are gone, only the ones that are", async () => {
                await addSource("work", source(["A", "B"]));
                await service.pull(project);

                provider.sources.work = source(["A"]);

                const summary = await service.pull(project, undefined, true, true);

                expect(summary).toContain("removed 1 documents");
                expect(summary).toContain(Path.join(".ai", "work", "B"));
                expect(exists("work", "A", "A.md")).toBe(true);
                expect(exists("work", "B")).toBe(false);
                expect(manifest("work")).toEqual([{id: "A", name: "A"}]);
            });

            it("does not remove anything without --clear", async () => {
                await addSource("work", source(["A", "B"]));
                await service.pull(project);

                provider.sources.work = source(["A"]);
                await service.pull(project);

                expect(exists("work", "B", "B.md")).toBe(true);
                expect(manifest("work")).toHaveLength(2);
            });

            it("keeps a document that could not be fetched", async () => {
                await addSource("work", source(["A", "B"]));
                await service.pull(project);

                provider.sources.work = source(["A", "B"], {B: new Error("boom")});

                const message = await failure(service.pull(project, undefined, true, true));

                expect(message).toContain("work: B: boom");
                expect(exists("work", "B", "B.md")).toBe(true);
                expect(manifest("work")).toContainEqual({id: "B", name: "B"});
            });

            it("deletes nothing when the list is incomplete", async () => {
                await addSource("work", source(["A", "B"]));
                await service.pull(project);

                provider.sources.work = {
                    pages: {"": {items: ["A"], next: "p2"}},
                    documents: {A: doc("A")},
                    listErrors: ["p2"]
                };

                const message = await failure(service.pull(project, undefined, true, true));

                expect(message).toContain("work: listing failed");
                expect(message).toContain("--clear skipped");
                expect(exists("work", "B", "B.md")).toBe(true);
                expect(manifest("work")).toHaveLength(2);
            });

            it("refuses to delete without a TTY and without --yes", async () => {
                await addSource("work", source(["A", "B"]));
                await service.pull(project);

                provider.sources.work = source(["A"]);

                const message = await failure(service.pull(project, undefined, true));

                expect(message).toContain("pass --yes");
                expect(select).not.toHaveBeenCalled();
                expect(exists("work", "B", "B.md")).toBe(true);
            });

            it("asks which documents to delete on a TTY, with nothing selected by default", async () => {
                await addSource("work", source(["A", "B", "C"]));
                await service.pull(project);

                provider.sources.work = source(["A"]);
                setTTY(true);
                select.mockResolvedValue([] as any);

                const summary = await service.pull(project, undefined, true);

                expect(select).toHaveBeenCalledTimes(1);
                expect(select.mock.calls[0][0]).toMatchObject({
                    multiple: true,
                    default: [],
                    options: [
                        {label: Path.join(".ai", "work", "B"), value: "0"},
                        {label: Path.join(".ai", "work", "C"), value: "1"}
                    ]
                });
                expect(summary).toContain("kept 2 documents");
                expect(summary).not.toContain("removed");
                expect(exists("work", "B", "B.md")).toBe(true);
                expect(exists("work", "C", "C.md")).toBe(true);
                expect(manifest("work")).toHaveLength(3);
            });

            it("deletes only the selected documents and keeps the rest in the manifest", async () => {
                await addSource("work", source(["A", "B", "C"]));
                await service.pull(project);

                provider.sources.work = source(["A"]);
                setTTY(true);
                select.mockResolvedValue(["1"] as any);

                const summary = await service.pull(project, undefined, true);

                expect(summary).toContain("removed 1 documents");
                expect(summary).toContain(Path.join(".ai", "work", "C"));
                expect(summary).toContain("kept 1 documents");
                expect(exists("work", "B", "B.md")).toBe(true);
                expect(exists("work", "C")).toBe(false);
                expect(manifest("work")).toEqual([
                    {id: "A", name: "A"},
                    {id: "B", name: "B"}
                ]);

                select.mockResolvedValue(["0"] as any);

                const next = await service.pull(project, undefined, true);

                expect(select.mock.calls[1][0].options).toEqual([
                    {label: Path.join(".ai", "work", "B"), value: "0"}
                ]);
                expect(next).toContain("removed 1 documents");
                expect(next).not.toContain("kept");
                expect(exists("work", "B")).toBe(false);
                expect(manifest("work")).toEqual([{id: "A", name: "A"}]);
            });

            it("deletes everything without asking with --yes, even on a TTY", async () => {
                await addSource("work", source(["A", "B", "C"]));
                await service.pull(project);

                provider.sources.work = source(["A"]);
                setTTY(true);

                const summary = await service.pull(project, undefined, true, true);

                expect(select).not.toHaveBeenCalled();
                expect(summary).toContain("removed 2 documents");
                expect(exists("work", "B")).toBe(false);
                expect(exists("work", "C")).toBe(false);
            });

            it("treats a renamed document as stale under its old name", async () => {
                await addSource("work", source(["10"], {"10": doc("10", "10-old")}));
                await service.pull(project);

                provider.sources.work = source(["10"], {"10": doc("10", "10-new")});
                await service.pull(project);

                expect(exists("work", "10-old", "10-old.md")).toBe(true);
                expect(manifest("work")).toEqual([
                    {id: "10", name: "10-old"},
                    {id: "10", name: "10-new"}
                ]);

                await service.pull(project, undefined, true, true);

                expect(exists("work", "10-old")).toBe(false);
                expect(exists("work", "10-new", "10-new.md")).toBe(true);
                expect(manifest("work")).toEqual([{id: "10", name: "10-new"}]);
            });

            it("does not delete a directory that another document took over", async () => {
                await addSource("work", source(["1"], {"1": {...doc("1", "x"), content: "first"}}));
                await service.pull(project);

                provider.sources.work = source(["2"], {"2": {...doc("2", "x"), content: "second"}});
                await service.pull(project, undefined, true, true);

                expect(read("work", "x", "x.md")).toBe("second");
                expect(manifest("work")).toEqual([{id: "2", name: "x"}]);
            });

            it("only touches the directory of its own instance", async () => {
                await addSource("work", source(["A"]));
                await addSource("home", source(["A"]));
                meta["kb.instances"] = "work,home";
                await service.pull(project);

                provider.sources.work = source([]);
                await service.pull(project, undefined, true, true);

                expect(exists("work", "A")).toBe(false);
                expect(exists("home", "A", "A.md")).toBe(true);
            });
        });
    });
});
