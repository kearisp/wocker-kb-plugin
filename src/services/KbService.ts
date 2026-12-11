import {Injectable, PluginConfigService, Project, FileSystem} from "@wocker/core";
import {promptInput, promptPath, promptSelect} from "@wocker/prompts";
import Path from "path";
import {ConfluenceProvider} from "../providers/ConfluenceProvider";
import {JiraProvider} from "../providers/JiraProvider";
import {TrelloProvider} from "../providers/TrelloProvider";
import {KbProvider} from "../types/KbProvider";
import {KbAccountType} from "../types/KbAccountType";
import {KbProviderContract} from "../types/KbProviderContract";
import {KbAccountRepository} from "../repositories/KbAccountRepository";
import {KbInstanceRepository} from "../repositories/KbInstanceRepository";
import {AccountTable} from "../makes/AccountTable";
import {InstanceTable} from "../makes/InstanceTable";
import {KbAccount} from "../makes/KbAccount";
import {KbInstance} from "../makes/KbInstance";
import {PullManifest} from "../makes/PullManifest";
import {AuthService} from "./AuthService";
import {isSafeName, saveAttachments, validateName} from "../utils";
import {
    ATTACHMENTS_DIR,
    CLEAR_PAGE_SIZE,
    DEFAULT_PATH,
    INSTANCES_META_KEY,
    PATH_META_KEY
} from "../env";


@Injectable()
export class KbService {
    protected readonly providers: Record<KbProvider | string, KbProviderContract>;

    public constructor(
        protected readonly pluginConfigService: PluginConfigService,
        protected readonly accountRepository: KbAccountRepository,
        protected readonly instanceRepository: KbInstanceRepository,
        protected readonly authService: AuthService,
        protected readonly jiraProvider: JiraProvider,
        protected readonly confluenceProvider: ConfluenceProvider,
        protected readonly trelloProvider: TrelloProvider
    ) {
        this.providers = {
            [KbProvider.JIRA]: jiraProvider,
            [KbProvider.CONFLUENCE]: confluenceProvider,
            [KbProvider.TRELLO]: trelloProvider
        };
    }

    public provider(providerType: KbProvider) {
        if(!this.providers[providerType]) {
            throw new Error(`Knowledgebase provider "${providerType}" not found`);
        }

        return this.providers[providerType];
    }

    public async list(options: {provider?: KbProvider} = {}): Promise<string> {
        const table = new InstanceTable();

        table.push(...this.instanceRepository.list({
            provider: options.provider
        }));

        return table.show(["name", "provider", "account"]).toString();
    }

    public async listAccounts(): Promise<string> {
        const table = new AccountTable();

        table.push(...await this.accountRepository.list());

        return table.show(["name", "type", "login"]).toString();
    }

    public getLinkedInstances(project: Project): string[] {
        return (project.getMeta(INSTANCES_META_KEY) || "")
            .split(",")
            .filter(Boolean);
    }

    public async create(params: {name?: string; provider?: KbProvider; account?: string} = {}): Promise<string> {
        let name = params.name,
            provider = params.provider;

        if(name) {
            const error = validateName(name);

            if(error !== true) {
                console.info(error);
                name = undefined;
            }
            else if(this.instanceRepository.has(name)) {
                console.info(`Instance "${name}" already exists`);
                name = undefined;
            }
        }

        if(!name) {
            name = await this.askInstanceName();
        }

        if(provider && !KbProvider.values().includes(provider)) {
            console.info(`Knowledgebase provider "${provider}" not found`);
            provider = undefined;
        }

        if(!provider) {
            provider = await this.selectProvider();
        }

        this.provider(provider);

        const account = await this.authService.resolveAccount(provider, params.account);

        this.instanceRepository.save(new KbInstance({
            name,
            provider,
            account: account.name
        }));

        return `Created instance "${name}" (${KbProvider.label(provider)}, account "${account.name}"). Run "ws kb:link ${name}" to link it to a project`;
    }

    public async link(project: Project, params: {instance?: string; path?: string} = {}): Promise<string> {
        const instance = await this.resolveInstance(params.instance),
              dataPath = await this.resolvePath(project, params.path),
              instances = this.getLinkedInstances(project);

        if(!instances.includes(instance.name)) {
            instances.push(instance.name);
        }

        project.setMeta(INSTANCES_META_KEY, instances.join(","));
        project.setMeta(PATH_META_KEY, dataPath);
        project.save();

        return `Linked instance "${instance.name}" to project "${project.name}", files go to ${Path.join(dataPath, instance.name)}`;
    }

    public getInstanceNames(): string[] {
        return this.instanceRepository.list().map((instance) => instance.name);
    }

    public async fetch(project: Project, instanceName?: string, page?: string): Promise<string> {
        const dataPath = this.getPath(project),
              names = this.getPullInstances(project, instanceName),
              {instance, account, provider} = await this.getSource(
                  names.length === 1 ? names[0] : await this.selectLinkedInstance(names)
              );

        if(!page) {
            page = await this.askPage();
        }

        const document = await provider.fetch(account, page);

        if(!document) {
            throw new Error(`Page "${page}" not found`);
        }

        if(!document.id || !isSafeName(document.name)) {
            throw new Error(`"${document.name}" cannot be used as a directory name`);
        }

        const fs = new FileSystem(project.path).cd(dataPath).cd(instance.name);

        const taken = PullManifest.make(fs).list().some((entry) => {
            return entry.name === document.name && entry.id !== document.id;
        });

        if(taken) {
            throw new Error(`Directory "${document.name}" belongs to another document of "${instance.name}"`);
        }

        const result = await this.saveDocument(fs, document),
              lines = [
                  `Saved ${Path.join(dataPath, instance.name, document.name, `${document.name}.md`)}`,
                  `Attachments: ${result.downloaded} downloaded, ${result.skipped} skipped, ${result.failed.length} failed`
              ];

        if(result.failed.length > 0) {
            throw new Error([...lines, ...result.failed.map((line) => `  ${line}`)].join("\n"));
        }

        return lines.join("\n");
    }

    public async pull(project: Project, instanceName?: string, clear?: boolean, yes?: boolean): Promise<string> {
        const dataPath = this.getPath(project),
              fs = new FileSystem(project.path).cd(dataPath),
              lines: string[] = [],
              errors: string[] = [];

        for(const name of this.getPullInstances(project, instanceName)) {
            let source: KbService.Source;

            try {
                source = await this.getSource(name);
            }
            catch(err) {
                errors.push((err as Error).message);
                continue;
            }

            try {
                const result = await this.pullInstance(source, fs, {dataPath, clear, yes});

                lines.push(...result.lines);
                errors.push(...result.errors);
            }
            catch(err) {
                errors.push(`${name}: ${(err as Error).message}`);
            }
        }

        if(errors.length > 0) {
            throw new Error([...lines, `${errors.length} failed:`, ...errors.map((line) => `  ${line}`)].join("\n"));
        }

        return lines.join("\n");
    }

    protected getPath(project: Project): string {
        const value = project.getMeta(PATH_META_KEY);

        if(!value) {
            throw new Error(`The directory for knowledge base files is not set for project "${project.name}". Run "ws kb:link" first`);
        }

        const relative = this.relativePath(project, value);

        if(!relative) {
            throw new Error(`Directory "${value}" is outside of the project. Run "ws kb:link --path <dir>" to change it`);
        }

        return relative;
    }

    protected getPullInstances(project: Project, name?: string): string[] {
        const linked = [...new Set(this.getLinkedInstances(project))];

        if(linked.length === 0) {
            throw new Error(`No instances are linked to project "${project.name}". Run "ws kb:link" first`);
        }

        if(name && !linked.includes(name)) {
            throw new Error(`Instance "${name}" is not linked to project "${project.name}". Run "ws kb:link ${name}" first`);
        }

        return name ? [name] : linked;
    }

    protected async getSource(name: string): Promise<KbService.Source> {
        const instance = this.instanceRepository.get(name);

        if(!instance) {
            throw new Error(`Instance "${name}" is linked to the project but does not exist. Run "ws kb:create ${name}"`);
        }

        if(validateName(instance.name) !== true) {
            throw new Error(`Instance name "${instance.name}" cannot be used as a directory name`);
        }

        const account = await this.accountRepository.get(instance.account);

        if(!account) {
            throw new Error(`Account "${instance.account}" of instance "${name}" does not exist. Run "ws kb:login ${instance.account}"`);
        }

        const provider = this.provider(instance.provider);

        if(!KbAccountType.supportedProviders(account.type).includes(instance.provider)) {
            throw new Error(`Account "${account.name}" of instance "${name}" is of the "${account.type}" type, which does not support the "${instance.provider}" provider`);
        }

        return {instance, account, provider};
    }

    protected async selectLinkedInstance(names: string[]): Promise<string> {
        if(!process.stdin.isTTY) {
            throw new Error("Pass the instance name: there is no terminal to ask for it");
        }

        return promptSelect<string>({
            message: "Instance",
            required: true,
            options: names.map((name) => {
                const instance = this.instanceRepository.get(name);

                return {
                    label: instance
                        ? `${name} (${KbProvider.label(instance.provider)}, account: ${instance.account})`
                        : name,
                    value: name
                };
            })
        });
    }

    protected async askPage(): Promise<string> {
        if(!process.stdin.isTTY) {
            throw new Error("Page is required: there is no terminal to ask for it");
        }

        return promptInput({
            message: "Page key or URL",
            required: "Page is required"
        });
    }

    protected async pullInstance(
        source: KbService.Source,
        fs: FileSystem,
        options: {dataPath: string; clear?: boolean; yes?: boolean}
    ): Promise<{lines: string[]; errors: string[]}> {
        const {instance, account, provider} = source;

        const instanceFs = fs.cd(instance.name),
              manifest = PullManifest.make(instanceFs),
              seen = new Set<string>(),
              cursors = new Set<string>(),
              failed = new Set<string>(),
              names = new Map<string, string>(),
              fresh: PullManifest.Entry[] = [],
              lines: string[] = [],
              errors: string[] = [];

        let documents = 0,
            downloaded = 0,
            skipped = 0,
            cursor: string | undefined,
            complete = false;

        try {
            do {
                const page = await provider.list(account, {cursor});

                for(const id of page.items) {
                    if(seen.has(id)) {
                        continue;
                    }

                    seen.add(id);

                    try {
                        const document = await provider.fetch(account, id);

                        if(!document) {
                            throw new Error("not found");
                        }

                        if(!document.id || !isSafeName(document.name)) {
                            throw new Error(`"${document.name}" cannot be used as a directory name`);
                        }

                        const owner = names.get(document.name);

                        if(owner !== undefined && owner !== document.id) {
                            throw new Error(`name "${document.name}" is already used by "${owner}"`);
                        }

                        names.set(document.name, document.id);

                        const result = await this.saveDocument(instanceFs, document);
                        const entry = {id: document.id, name: document.name};

                        manifest.add(entry);
                        manifest.save();
                        fresh.push(entry);
                        documents++;
                        downloaded += result.downloaded;
                        skipped += result.skipped;
                        errors.push(...result.failed.map((line) => `${instance.name}: ${id}: ${line}`));
                    }
                    catch(err) {
                        failed.add(id);
                        errors.push(`${instance.name}: ${id}: ${(err as Error).message}`);
                    }
                }

                cursor = page.next;

                if(cursor) {
                    if(cursors.has(cursor)) {
                        throw new Error(`the provider returned the cursor "${cursor}" twice`);
                    }

                    cursors.add(cursor);
                }
            }
            while(cursor);

            complete = true;
        }
        catch(err) {
            errors.push(`${instance.name}: listing failed: ${(err as Error).message}`);
        }

        lines.push(`${instance.name}: ${documents} documents, attachments: ${downloaded} downloaded, ${skipped} skipped`);

        if(options.clear) {
            if(!complete) {
                lines.push(`${instance.name}: --clear skipped because the list of documents is incomplete`);
            }
            else {
                const stale = manifest.list().filter((entry) => {
                    return !failed.has(entry.id) && !fresh.some((item) => PullManifest.isSame(item, entry));
                });

                if(stale.length > 0) {
                    const result = await this.clearStale(instance, instanceFs, manifest, stale, names, options);

                    lines.push(...result.lines);
                    errors.push(...result.errors);
                }
            }
        }

        return {lines, errors};
    }

    protected async clearStale(
        instance: KbInstance,
        fs: FileSystem,
        manifest: PullManifest,
        stale: PullManifest.Entry[],
        names: Map<string, string>,
        options: {dataPath: string; yes?: boolean}
    ): Promise<{lines: string[]; errors: string[]}> {
        const paths = stale.map((entry) => Path.join(options.dataPath, instance.name, entry.name)),
              list = paths.map((path) => `  ${path}`).join("\n");

        if(!options.yes && !process.stdin.isTTY) {
            return {
                lines: [],
                errors: [`${instance.name}: no longer available:\n${list}\n  Refusing to delete without a TTY, pass --yes. Nothing was deleted.`]
            };
        }

        const selected = options.yes
            ? stale.map((_, index) => index)
            : (await promptSelect({
                message: `Select local documents of "${instance.name}" to delete, they are no longer available`,
                multiple: true,
                pageSize: CLEAR_PAGE_SIZE,
                default: [],
                options: paths.map((path, index) => ({label: path, value: String(index)}))
            })).map(Number);

        const lines: string[] = [];

        if(selected.length > 0) {
            for(const index of selected) {
                const entry = stale[index];

                // A document pulled in this run may have taken over the directory of a stale one.
                if(!names.has(entry.name)) {
                    fs.rm(entry.name, {
                        recursive: true,
                        force: true
                    });
                }

                manifest.remove(entry);
            }

            manifest.save();

            lines.push(`${instance.name}: removed ${selected.length} documents:\n${selected.map((index) => `  ${paths[index]}`).join("\n")}`);
        }

        if(selected.length < stale.length) {
            lines.push(`${instance.name}: kept ${stale.length - selected.length} documents that are no longer available`);
        }

        return {lines, errors: []};
    }

    protected async saveDocument(fs: FileSystem, document: KbProviderContract.Document) {
        const documentFs = fs.cd(document.name);

        documentFs.mkdir("", {
            recursive: true
        });
        documentFs.writeFile(`${document.name}.md`, document.content);

        return saveAttachments(documentFs.cd(ATTACHMENTS_DIR), document.attachments);
    }

    protected async askInstanceName(): Promise<string> {
        return promptInput({
            message: "Instance name",
            required: "Instance name is required",
            validate: (value?: string) => {
                if(value && this.instanceRepository.has(value)) {
                    return `Instance "${value}" already exists`;
                }

                return validateName(value);
            }
        });
    }

    protected async selectProvider(): Promise<KbProvider> {
        const providers = KbProvider.values();

        if(providers.length === 1) {
            return providers[0];
        }

        return promptSelect<KbProvider>({
            message: "Provider",
            required: true,
            options: KbProvider.options()
        });
    }

    protected async selectInstance(): Promise<KbInstance | undefined> {
        const instances = this.instanceRepository.list();

        if(instances.length <= 1) {
            return instances[0];
        }

        const name = await promptSelect<string>({
            message: "Instance",
            required: true,
            options: instances.map((instance) => {
                return {
                    label: `${instance.name} (${KbProvider.label(instance.provider)}, account: ${instance.account})`,
                    value: instance.name
                };
            })
        });

        return instances.find((instance) => instance.name === name);
    }

    protected async resolveInstance(name?: string): Promise<KbInstance> {
        if(name) {
            const instance = this.instanceRepository.get(name);

            if(instance) {
                return instance;
            }

            console.info(`Instance "${name}" not found`);
        }

        const instance = await this.selectInstance();

        if(!instance) {
            throw new Error("No instances found. Run \"ws kb:create\" first");
        }

        return instance;
    }

    protected relativePath(project: Project, value?: string): string | undefined {
        if(!value) {
            return undefined;
        }

        const relative = Path.relative(project.path, Path.resolve(project.path, value)) || ".";

        // "kb:pull --clear" deletes directories inside this path, so it has to stay within the project.
        if(relative === ".." || relative.startsWith(`..${Path.sep}`) || Path.isAbsolute(relative)) {
            return undefined;
        }

        return relative;
    }

    protected async resolvePath(project: Project, override?: string): Promise<string> {
        const current = project.getMeta(PATH_META_KEY);

        if(override) {
            const relative = this.relativePath(project, override);

            if(relative) {
                return relative;
            }

            if(!process.stdin.isTTY) {
                throw new Error(`Directory "${override}" is outside of the project`);
            }

            console.info(`Directory "${override}" is outside of the project`);
        }

        if(!process.stdin.isTTY) {
            if(current) {
                return current;
            }

            throw new Error("Pass --path: there is no terminal to ask for the directory");
        }

        const value = await promptPath({
            message: "Directory for knowledge base files (relative to the project): ",
            basePath: project.path,
            filter: "directory",
            showHidden: true,
            default: current || DEFAULT_PATH,
            validate: (value?: string) => {
                return this.relativePath(project, value)
                    ? true
                    : "The directory has to be inside the project";
            }
        });

        return this.relativePath(project, value)!;
    }
}

export namespace KbService {
    export type Source = {
        instance: KbInstance;
        account: KbAccount;
        provider: KbProviderContract;
    };
}
