import {describe, it, expect, jest} from "@jest/globals";
import {KbController} from "./KbController";
import {KbAccountType} from "../types/KbAccountType";
import {KbProvider} from "../types/KbProvider";


const methods = Object.getOwnPropertyNames(KbController.prototype).filter((method) => method !== "constructor");

const metadata = (key: string, method: string): any[] => {
    return (Reflect as any).getMetadata(key, (KbController.prototype as any)[method]) || [];
};

const commands = (): string[] => {
    return methods.reduce<string[]>((result, method) => result.concat(metadata("command", method)), []);
};

const completions = (): {name: string; command?: string}[] => {
    return methods.reduce<{name: string; command?: string}[]>((result, method) => {
        return result.concat(metadata("completion", method));
    }, []);
};

describe("KbController", () => {
    const project = {name: "shop"};
    const kbService = {
        list: jest.fn<(options: unknown) => Promise<string>>(),
        listAccounts: jest.fn<() => Promise<string>>(),
        getInstanceNames: jest.fn<() => string[]>(),
        getLinkedInstances: jest.fn<(project: unknown) => string[]>(),
        fetch: jest.fn<(project: unknown, instance?: string, page?: string) => Promise<string>>()
    };
    const projectService = {
        get: jest.fn<(name?: string) => unknown>()
    };
    const authService = {
        auth: jest.fn<(params: unknown) => Promise<unknown>>()
    };
    const controller = new KbController(projectService as any, kbService as any, authService as any);

    describe("commands", () => {
        it("registers the expected commands", () => {
            expect(commands().sort()).toEqual([
                "kb:accounts",
                "kb:create [instance]",
                "kb:fetch [instance] [page]",
                "kb:link [instance]",
                "kb:login [account]",
                "kb:ls",
                "kb:pull [instance]"
            ]);
        });

        it("lists the instances of the given provider", async () => {
            kbService.list.mockResolvedValue("instances");

            expect(await controller.list(KbProvider.JIRA)).toBe("instances");
            expect(kbService.list).toHaveBeenCalledWith({provider: "jira"});
        });

        it("lists the accounts with a separate command", async () => {
            kbService.listAccounts.mockResolvedValue("accounts");

            expect(await controller.accounts()).toBe("accounts");
        });

        it("passes the account and its credentials to the auth service on login", async () => {
            authService.auth.mockResolvedValue({});

            await controller.login("work", "me@x.io", KbAccountType.ATLASSIAN, "https://acme.atlassian.net");

            expect(authService.auth).toHaveBeenCalledWith({
                name: "work",
                login: "me@x.io",
                type: "atlassian",
                url: "https://acme.atlassian.net"
            });
        });

        it("passes the instance, the page and the project to fetch", async () => {
            projectService.get.mockReturnValue(project);
            kbService.fetch.mockResolvedValue("saved");

            expect(await controller.fetch("work", "PROJ-1", "shop")).toBe("saved");
            expect(projectService.get).toHaveBeenCalledWith("shop");
            expect(kbService.fetch).toHaveBeenCalledWith(project, "work", "PROJ-1");
        });
    });

    describe("completions", () => {
        it("completes the instance of link, pull and fetch", () => {
            expect(completions().map((item) => `${item.name} ${item.command}`).sort()).toEqual([
                "instance kb:fetch [instance] [page]",
                "instance kb:link [instance]",
                "instance kb:pull [instance]"
            ]);
        });

        it("only completes arguments of commands that exist", () => {
            const known = commands();

            for(const completion of completions()) {
                expect(known).toContain(completion.command);
            }
        });

        it("offers every instance for link", () => {
            kbService.getInstanceNames.mockReturnValue(["work", "home"]);

            expect(controller.getInstanceNames()).toEqual(["work", "home"]);
        });

        it("offers the instances linked to the project for pull and fetch", () => {
            projectService.get.mockReturnValue(project);
            kbService.getLinkedInstances.mockReturnValue(["work"]);

            expect(controller.getLinkedInstanceNames("shop")).toEqual(["work"]);
            expect(projectService.get).toHaveBeenCalledWith("shop");
            expect(kbService.getLinkedInstances).toHaveBeenCalledWith(project);
        });

        it("offers nothing outside of a project", () => {
            projectService.get.mockImplementation(() => {
                throw new Error("Project not found");
            });

            expect(controller.getLinkedInstanceNames()).toEqual([]);
        });
    });
});
