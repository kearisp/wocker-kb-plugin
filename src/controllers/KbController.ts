import {
    Controller,
    Command,
    Completion,
    Param,
    Option,
    Description,
    ProjectService
} from "@wocker/core";
import {KbService} from "../services/KbService";
import {AuthService} from "../services/AuthService";
import {KbProvider} from "../types/KbProvider";
import {KbAccountType} from "../types/KbAccountType";


@Controller()
@Description("Knowledge base commands")
export class KbController {
    public constructor(
        protected readonly projectService: ProjectService,
        protected readonly kbService: KbService,
        protected readonly authService: AuthService
    ) {}

    @Command("kb:ls")
    @Description("Lists the knowledge base instances.")
    public async list(
        @Option("provider", "p")
        @Description("Show only the instances of this provider")
        provider?: KbProvider
    ) {
        return this.kbService.list({provider});
    }

    @Command("kb:accounts")
    @Description("Lists the knowledge base accounts.")
    public async accounts() {
        return this.kbService.listAccounts();
    }

    @Command("kb:login [account]")
    @Description("Creates a knowledge base account or updates the credentials of an existing one.")
    public async login(
        @Param("account")
        @Description("Account name")
        account?: string,
        @Option("login")
        @Description("Account login: the email for Atlassian, the API key for Trello")
        login?: string,
        @Option("type", "t")
        @Description("Account type")
        type?: KbAccountType,
        @Option("url")
        @Description("Site URL of the knowledge base")
        url?: string
    ) {
        await this.authService.auth({
            name: account,
            login,
            type,
            url
        });
    }

    @Command("kb:create [instance]")
    @Description("Creates a knowledge base instance that uses an existing or a new account.")
    public async create(
        @Param("instance")
        @Description("Instance name")
        instance?: string,
        @Option("provider", "p")
        @Description("Knowledge base provider")
        provider?: KbProvider,
        @Option("account", "a")
        @Description("Account name; it is created when it does not exist")
        account?: string
    ) {
        return this.kbService.create({
            name: instance,
            provider,
            account
        });
    }

    @Command("kb:fetch [instance] [page]")
    @Description("Downloads a knowledge base page with its attachments as markdown into the project.")
    public async fetch(
        @Param("instance")
        @Description("Instance name")
        instance?: string,
        @Param("page")
        @Description("Page key or URL")
        page?: string,
        @Option("name", "n")
        @Description("Project name")
        name?: string
    ) {
        const project = this.projectService.get(name);

        return this.kbService.fetch(project, instance, page);
    }

    @Command("kb:pull [instance]")
    @Description("Downloads all documents assigned to you from the linked instances into the project.")
    public async pull(
        @Param("instance")
        @Description("Instance name")
        instance?: string,
        @Option("name", "n")
        @Description("Project name")
        name?: string,
        @Option("clear", "c")
        @Description("Delete previously pulled tasks that are no longer assigned to you")
        clear?: boolean,
        @Option("yes", "y")
        @Description("Delete all of them without asking which ones")
        yes?: boolean
    ) {
        const project = this.projectService.get(name);

        return this.kbService.pull(project, instance, clear, yes);
    }

    @Command("kb:link [instance]")
    @Description("Links an instance to the project and sets the directory for its files")
    public async link(
        @Param("instance")
        @Description("Instance name")
        instance?: string,
        @Option("name", "n")
        @Description("Project name")
        name?: string,
        @Option("path")
        @Description("Directory (relative to the project) for the downloaded files")
        path?: string
    ) {
        const project = this.projectService.get(name);

        return this.kbService.link(project, {
            instance,
            path
        });
    }

    @Completion("instance", "kb:link [instance]")
    public getInstanceNames(): string[] {
        return this.kbService.getInstanceNames();
    }

    @Completion("instance", "kb:pull [instance]")
    @Completion("instance", "kb:fetch [instance] [page]")
    public getLinkedInstanceNames(
        @Option("name", "n")
        name?: string
    ): string[] {
        try {
            return this.kbService.getLinkedInstances(this.projectService.get(name));
        }
        catch(err) {
            return [];
        }
    }
}
