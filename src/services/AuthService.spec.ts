import {describe, it, expect, beforeEach, afterEach, jest} from "@jest/globals";
import {FileSystem} from "@wocker/core";
import {promptInput, promptSelect} from "@wocker/prompts";
import FS from "fs";
import OS from "os";
import Path from "path";
import {AuthService} from "./AuthService";
import {KbConfigService} from "./KbConfigService";
import {KbAccountRepository} from "../repositories/KbAccountRepository";
import {KbAccount} from "../makes/KbAccount";
import {KbAccountType} from "../types/KbAccountType";
import {KbProvider} from "../types/KbProvider";
import {NEW_ACCOUNT_OPTION} from "../env";


jest.mock("@wocker/prompts", () => ({
    ...(jest.requireActual("@wocker/prompts") as object),
    promptInput: jest.fn(),
    promptSelect: jest.fn()
}));


const failure = async (promise: Promise<unknown>): Promise<string> => {
    try {
        await promise;
    }
    catch(err) {
        return (err as Error).message;
    }

    throw new Error("Expected the promise to reject");
};

describe("AuthService", () => {
    const input = promptInput as unknown as jest.Mock<(options: any) => Promise<string>>;
    const select = promptSelect as unknown as jest.Mock<(options: any) => Promise<string>>;
    const unexpectedPrompt = async () => {
        throw new Error("Unexpected prompt");
    };

    let root: string;
    let secrets: Map<string, string>;
    let accounts: KbAccountRepository;
    let service: AuthService;
    let info: ReturnType<typeof jest.spyOn>;

    const makeAccounts = () => {
        return new KbAccountRepository({
            get: async (key: string) => secrets.get(key),
            set: async (key: string, value: string) => { secrets.set(key, value); }
        } as any, new KbConfigService({fs: new FileSystem(root)} as any));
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

    const answerCredentials = () => {
        input
            .mockResolvedValueOnce("https://new.atlassian.net")
            .mockResolvedValueOnce("me@x.io")
            .mockResolvedValueOnce("typed-token");
    };

    const answerTrello = () => {
        input
            .mockResolvedValueOnce("the-key")
            .mockResolvedValueOnce("the-token");
    };

    const keepDefaults = () => {
        input.mockImplementation(async (options: any) => options.default ?? "");
    };

    beforeEach(() => {
        root = FS.mkdtempSync(Path.join(OS.tmpdir(), "kb-auth-"));
        secrets = new Map();
        accounts = makeAccounts();
        service = new AuthService(accounts);

        input.mockReset();
        select.mockReset();
        input.mockImplementation(unexpectedPrompt);
        select.mockImplementation(unexpectedPrompt);
        info = jest.spyOn(console, "info").mockImplementation(() => {});
    });

    afterEach(() => {
        info.mockRestore();
        FS.rmSync(root, {recursive: true, force: true});
    });

    describe("auth", () => {
        it("creates an account from the given parameters without prompts", async () => {
            const account = await service.auth({
                name: "work",
                type: KbAccountType.ATLASSIAN,
                url: "https://x.atlassian.net",
                login: "me@x.io",
                token: "secret"
            });

            expect(account).toMatchObject({
                name: "work",
                type: "atlassian",
                url: "https://x.atlassian.net",
                login: "me@x.io",
                token: "secret"
            });
            expect(accounts.has("work")).toBe(true);
            expect(secrets.get("kb:token:work")).toBe("secret");
            expect(input).not.toHaveBeenCalled();
            expect(select).not.toHaveBeenCalled();
        });

        it("asks for the missing url, login and token", async () => {
            answerCredentials();

            const account = await service.auth({name: "work", type: KbAccountType.ATLASSIAN});

            expect(input.mock.calls.map(([options]) => options.message)).toEqual(["Atlassian site URL", "Email", "Token"]);
            expect(input.mock.calls[2][0]).toMatchObject({type: "password", required: true});
            expect(account).toMatchObject({url: "https://new.atlassian.net", login: "me@x.io", token: "typed-token"});
        });

        it("offers the current values of an existing account and keeps its token when left empty", async () => {
            await addAccount("work", {url: "https://old.atlassian.net"});
            keepDefaults();

            const account = await service.auth({name: "work", login: "new@x.io"});

            expect(input.mock.calls.map(([options]) => options.message)).toEqual([
                "Atlassian site URL",
                "Token (leave empty to keep the current one)"
            ]);
            expect(input.mock.calls[0][0].default).toBe("https://old.atlassian.net");
            expect(input.mock.calls[1][0]).toMatchObject({required: false});
            expect(account).toMatchObject({url: "https://old.atlassian.net", login: "new@x.io", token: "token"});
            expect((await accounts.get("work"))!.login).toBe("new@x.io");
            expect(accounts.config.accounts).toHaveLength(1);
        });

        it("asks for the name when a new account is chosen, rejecting taken and malformed names", async () => {
            await addAccount("taken");
            select.mockResolvedValueOnce(NEW_ACCOUNT_OPTION);
            input.mockResolvedValueOnce("home");
            answerCredentials();

            const account = await service.auth({type: KbAccountType.ATLASSIAN});
            const {validate} = input.mock.calls[0][0];

            expect(account.name).toBe("home");
            expect(input.mock.calls[0][0].message).toBe("Account name");
            expect(validate("taken")).toContain("already exists");
            expect(validate("..")).not.toBe(true);
            expect(validate("bad name")).not.toBe(true);
            expect(validate("fresh")).toBe(true);
        });

        it("offers the existing accounts and edits the chosen one", async () => {
            await addAccount("work");
            select.mockResolvedValueOnce("work");
            keepDefaults();

            const account = await service.auth();
            const options = select.mock.calls[0][0].options;

            expect(options.map((item: any) => item.value)).toEqual(["work", NEW_ACCOUNT_OPTION]);
            expect(options[0].label).toContain("Atlassian");
            expect(account.name).toBe("work");
            expect(input.mock.calls.map(([prompt]) => prompt.message)).not.toContain("Account name");
        });

        it("reports an invalid name and asks again", async () => {
            input.mockResolvedValueOnce("work");

            const account = await service.auth({
                name: "bad name",
                type: KbAccountType.ATLASSIAN,
                url: "u",
                login: "l",
                token: "t"
            });

            expect(info).toHaveBeenCalledWith(expect.stringContaining("Name can contain only"));
            expect(account.name).toBe("work");
        });

        it("asks for the type of a new account", async () => {
            select.mockResolvedValueOnce(KbAccountType.TRELLO);
            answerTrello();

            const account = await service.auth({name: "boards"});

            expect(select.mock.calls[0][0].options.map((item: any) => item.value)).toEqual(["atlassian", "trello"]);
            expect(account.type).toBe("trello");
        });

        it("reports an unknown type and asks for it", async () => {
            select.mockResolvedValueOnce(KbAccountType.ATLASSIAN);

            const account = await service.auth({
                name: "work",
                type: "nope" as KbAccountType,
                url: "u",
                login: "l",
                token: "t"
            });

            expect(info).toHaveBeenCalledWith("Knowledgebase account type \"nope\" not found");
            expect(account.type).toBe("atlassian");
        });

        it("does not ask for the type of an existing account", async () => {
            await addAccount("boards", {type: KbAccountType.TRELLO, login: "key"});
            keepDefaults();

            const account = await service.auth({name: "boards"});

            expect(select).not.toHaveBeenCalled();
            expect(account.type).toBe("trello");
        });

        it("refuses to change the type of an existing account", async () => {
            await addAccount("work", {type: "other" as KbAccountType});

            const message = await failure(service.auth({name: "work", type: KbAccountType.ATLASSIAN}));

            expect(message).toContain("is of the \"other\" type");
            expect((await accounts.get("work"))!.type).toBe("other");
        });

        it("cannot authorize an account of a type it does not know", async () => {
            await addAccount("work", {type: "other" as KbAccountType});

            expect(await failure(service.auth({name: "work"}))).toBe("Knowledgebase account type \"other\" not found");
        });
    });

    describe("resolveAccount", () => {
        it("returns an existing account the provider can use without prompts", async () => {
            await addAccount("acme");

            const account = await service.resolveAccount(KbProvider.JIRA, "acme");

            expect(account.name).toBe("acme");
            expect(input).not.toHaveBeenCalled();
            expect(select).not.toHaveBeenCalled();
        });

        it("creates the account when the given one does not exist", async () => {
            answerCredentials();

            const account = await service.resolveAccount(KbProvider.JIRA, "acme");

            expect(account).toMatchObject({name: "acme", type: "atlassian", login: "me@x.io"});
            expect(accounts.has("acme")).toBe(true);
            expect(input.mock.calls.map(([options]) => options.message)).not.toContain("Account name");
            expect(select).not.toHaveBeenCalled();
        });

        it("refuses an account whose type does not support the provider", async () => {
            await addAccount("acme", {type: "other" as KbAccountType});

            expect(await failure(service.resolveAccount(KbProvider.JIRA, "acme"))).toBe(
                "Account \"acme\" is of the \"other\" type, which does not support the \"jira\" provider"
            );
        });

        it("reports a malformed name and asks for another one", async () => {
            input.mockResolvedValueOnce("acme");
            answerCredentials();

            const account = await service.resolveAccount(KbProvider.JIRA, "bad name");

            expect(info).toHaveBeenCalledWith(expect.stringContaining("Name can contain only"));
            expect(account.name).toBe("acme");
        });

        it("offers only the accounts the provider can use, and takes the chosen one", async () => {
            await addAccount("acme");
            await addAccount("other", {type: "other" as KbAccountType});
            select.mockResolvedValueOnce("acme");

            const account = await service.resolveAccount(KbProvider.JIRA);

            expect(select.mock.calls[0][0].options.map((item: any) => item.value)).toEqual(["acme", NEW_ACCOUNT_OPTION]);
            expect(account.name).toBe("acme");
            expect(input).not.toHaveBeenCalled();
        });

        it("creates a new account when asked to", async () => {
            await addAccount("acme");
            select.mockResolvedValueOnce(NEW_ACCOUNT_OPTION);
            input.mockResolvedValueOnce("home");
            answerCredentials();

            const account = await service.resolveAccount(KbProvider.JIRA);

            expect(account.name).toBe("home");
            expect(accounts.has("acme")).toBe(true);
            expect(accounts.has("home")).toBe(true);
        });

        it("goes straight to a new account when no account fits", async () => {
            await addAccount("other", {type: "other" as KbAccountType});
            input.mockResolvedValueOnce("acme");
            answerCredentials();

            const account = await service.resolveAccount(KbProvider.JIRA);

            expect(account.name).toBe("acme");
            expect(select).not.toHaveBeenCalled();
        });

        it("lets an Atlassian account serve Jira and Confluence", async () => {
            await addAccount("acme");

            expect((await service.resolveAccount(KbProvider.JIRA, "acme")).name).toBe("acme");
            expect((await service.resolveAccount(KbProvider.CONFLUENCE, "acme")).name).toBe("acme");
            expect(input).not.toHaveBeenCalled();
        });

        it("offers only Trello accounts for Trello", async () => {
            await addAccount("acme");
            await addAccount("boards", {type: KbAccountType.TRELLO, login: "key", url: undefined});
            select.mockResolvedValueOnce("boards");

            const account = await service.resolveAccount(KbProvider.TRELLO);

            expect(select.mock.calls[0][0].options.map((item: any) => item.value)).toEqual(["boards", NEW_ACCOUNT_OPTION]);
            expect(select.mock.calls[0][0].options[0].label).toBe("boards (Trello)");
            expect(account.name).toBe("boards");
        });

        it("refuses a Trello account for Jira and an Atlassian account for Trello", async () => {
            await addAccount("acme");
            await addAccount("boards", {type: KbAccountType.TRELLO, login: "key"});

            expect(await failure(service.resolveAccount(KbProvider.JIRA, "boards"))).toContain("does not support the \"jira\" provider");
            expect(await failure(service.resolveAccount(KbProvider.TRELLO, "acme"))).toContain("does not support the \"trello\" provider");
        });

        it("creates a Trello account for Trello without asking for the type", async () => {
            answerTrello();

            const account = await service.resolveAccount(KbProvider.TRELLO, "boards");

            expect(account).toMatchObject({name: "boards", type: "trello", login: "the-key", token: "the-token"});
            expect(select).not.toHaveBeenCalled();
        });
    });

    describe("trello", () => {
        it("takes the API key and the token from the parameters without prompts", async () => {
            const account = await service.auth({
                name: "boards",
                type: KbAccountType.TRELLO,
                login: "the-key",
                token: "the-token"
            });

            expect(account).toMatchObject({name: "boards", type: "trello", login: "the-key", token: "the-token"});
            expect(account.url).toBeUndefined();
            expect(secrets.get("kb:token:boards")).toBe("the-token");
            expect(input).not.toHaveBeenCalled();
            expect(info).not.toHaveBeenCalled();
        });

        it("asks for the API key and the token and tells where to create the token", async () => {
            answerTrello();

            await service.auth({name: "boards", type: KbAccountType.TRELLO});

            expect(input.mock.calls.map(([options]) => options.message)).toEqual(["Trello API key", "Token"]);
            expect(input.mock.calls[1][0]).toMatchObject({type: "password", required: true});

            const lines = (info.mock.calls as unknown[][]).map(([line]) => String(line)),
                  hint = lines.find((line) => line.startsWith("Create a token"))!,
                  url = new URL(hint.replace("Create a token: ", ""));

            expect(url.origin + url.pathname).toBe("https://trello.com/1/authorize");
            expect(url.searchParams.get("key")).toBe("the-key");
            expect(url.searchParams.get("scope")).toBe("read");
            expect(url.searchParams.get("response_type")).toBe("token");
        });

        it("keeps the current key and token of an existing account when left empty", async () => {
            await addAccount("boards", {type: KbAccountType.TRELLO, login: "old-key", token: "old-token"});
            keepDefaults();

            const account = await service.auth({name: "boards"});

            expect(input.mock.calls[0][0].default).toBe("old-key");
            expect(input.mock.calls[1][0]).toMatchObject({message: "Token (leave empty to keep the current one)", required: false});
            expect(account).toMatchObject({login: "old-key", token: "old-token"});
        });
    });
});
