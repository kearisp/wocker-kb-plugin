import {describe, it, expect, beforeEach, afterEach} from "@jest/globals";
import {FileSystem} from "@wocker/core";
import FS from "fs";
import OS from "os";
import Path from "path";
import {KbInstanceRepository} from "./KbInstanceRepository";
import {KbAccountRepository} from "./KbAccountRepository";
import {KbConfigService} from "../services/KbConfigService";
import {KbAccount} from "../makes/KbAccount";
import {KbInstance} from "../makes/KbInstance";
import {KbAccountType} from "../types/KbAccountType";
import {KbProvider} from "../types/KbProvider";


describe("KbInstanceRepository", () => {
    let dir: string;

    const make = () => {
        const configService = new KbConfigService({fs: new FileSystem(dir)} as any),
              secrets = new Map<string, string>();

        return {
            instances: new KbInstanceRepository(configService),
            accounts: new KbAccountRepository({
                get: async (key: string) => secrets.get(key),
                set: async (key: string, value: string) => { secrets.set(key, value); }
            } as any, configService)
        };
    };

    const instance = (name: string, account = "acme") => new KbInstance({name, provider: KbProvider.JIRA, account});

    beforeEach(() => {
        dir = FS.mkdtempSync(Path.join(OS.tmpdir(), "kb-instances-"));
    });

    afterEach(() => {
        FS.rmSync(dir, {recursive: true, force: true});
    });

    it("saves instances and reads them back from the file", () => {
        make().instances.save(instance("work-jira"));

        const {instances} = make();

        expect(instances.has("work-jira")).toBe(true);
        expect(instances.has("nope")).toBe(false);
        expect(instances.get("work-jira")).toMatchObject({name: "work-jira", provider: "jira", account: "acme"});
        expect(instances.get("nope")).toBeUndefined();
    });

    it("stores only public data, in the config file", () => {
        make().instances.save(instance("work-jira"));

        expect(JSON.parse(FS.readFileSync(Path.join(dir, "config.json"), "utf8"))).toEqual({
            instances: [{name: "work-jira", provider: "jira", account: "acme"}]
        });
    });

    it("updates an instance by name without duplicating it", () => {
        const {instances} = make();

        instances.save(instance("work-jira", "acme"));
        instances.save(instance("work-jira", "other"));

        expect(make().instances.list()).toHaveLength(1);
        expect(make().instances.get("work-jira")!.account).toBe("other");
    });

    it("filters by name, provider and account", () => {
        const {instances} = make();

        instances.save(instance("a", "acme"));
        instances.save(instance("b", "acme"));
        instances.save(instance("c", "home"));

        expect(instances.list({account: "acme"}).map((item) => item.name)).toEqual(["a", "b"]);
        expect(instances.list({name: ["a", "c"]}).map((item) => item.name)).toEqual(["a", "c"]);
        expect(instances.list({name: "b"}).map((item) => item.name)).toEqual(["b"]);
        expect(instances.list({provider: KbProvider.JIRA})).toHaveLength(3);
        expect(instances.list({provider: "nope" as KbProvider})).toEqual([]);
    });

    it("lets several instances use one account", () => {
        const {instances} = make();

        instances.save(instance("mine", "acme"));
        instances.save(instance("team", "acme"));

        expect(make().instances.list({account: "acme"})).toHaveLength(2);
    });

    it("shares one config with the account repository, so neither overwrites the other", async () => {
        const {instances, accounts} = make();

        await accounts.save(new KbAccount({name: "acme", type: KbAccountType.ATLASSIAN, url: "u", login: "l", token: "t"}));
        instances.save(instance("work-jira"));
        await accounts.save(new KbAccount({name: "home", type: KbAccountType.ATLASSIAN, url: "u", login: "l", token: "t"}));

        const fresh = make();

        expect(fresh.accounts.config.accounts.map((account) => account.name)).toEqual(["acme", "home"]);
        expect(fresh.instances.list().map((item) => item.name)).toEqual(["work-jira"]);
    });
});
