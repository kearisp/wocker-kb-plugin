import {Injectable} from "@wocker/core";
import {KbProviderContract} from "../types/KbProviderContract";
import {KbAccount} from "../makes/KbAccount";
import {AdfRenderer} from "../makes/AdfRenderer";
import {AtlassianService} from "../services/AtlassianService";
import {AtlassianClient} from "../clients/AtlassianClient";
import {ConfluenceComment, ConfluencePage, ConfluenceRef} from "../types/ConfluencePage";
import {KbAttachment} from "../types/KbAttachment";
import {
    assignLocalNames,
    formatDate,
    isTinyLink,
    makeDocumentName,
    makeMediaResolver,
    parsePageId,
    renderPageMarkdown
} from "../utils";
import {
    CONFLUENCE_ADF_QUERY,
    CONFLUENCE_PULL_CQL,
    CONFLUENCE_SEARCH_PAGE_SIZE,
    CONFLUENCE_SEARCH_PATH,
    CONFLUENCE_WIKI_PATH
} from "../env";


@Injectable()
export class ConfluenceProvider extends KbProviderContract {
    public constructor(
        protected readonly atlassianService: AtlassianService
    ) {
        super();
    }

    public async fetch(account: KbAccount, page: string): Promise<KbProviderContract.Document | null> {
        const client = this.atlassianService.client(account),
              result = await this.getPage(client, await this.resolvePageId(client, page));

        return {
            id: result.id,
            name: makeDocumentName(result.id, result.title),
            content: renderPageMarkdown(result),
            attachments: result.attachments.map((attachment) => ({
                name: attachment.localName,
                size: attachment.size,
                download: (target) => client.download(attachment.url, target, attachment.filename)
            }))
        };
    }

    public async list(account: KbAccount, params: KbProviderContract.ListParams = {}): Promise<KbProviderContract.Page> {
        const client = this.atlassianService.client(account);

        const page = params.cursor
            ? await client.get<any>(params.cursor)
            : await client.get<any>(CONFLUENCE_SEARCH_PATH, {
                cql: CONFLUENCE_PULL_CQL,
                limit: CONFLUENCE_SEARCH_PAGE_SIZE
            });

        return {
            items: (page.results || []).map((item: any) => String(item.id)),
            next: ConfluenceProvider.toPath(page._links?.next)
        };
    }

    protected async resolvePageId(client: AtlassianClient, input: string): Promise<string> {
        const id = parsePageId(input);

        if(id) {
            return id;
        }

        if(isTinyLink(input)) {
            const url = new URL(input),
                  resolved = parsePageId(await client.finalUrl(url.pathname + url.search));

            if(resolved) {
                return resolved;
            }
        }

        throw new Error(`Cannot find a Confluence page id in "${input}". Pass a page URL or id.`);
    }

    protected async getAll<T = any>(client: AtlassianClient, path: string, query: Record<string, any> = {}): Promise<T[]> {
        const results: T[] = [];

        let next: string | undefined = path,
            params: Record<string, any> = query;

        while(next) {
            const page: any = await client.get(next, params);

            results.push(...page.results || []);
            next = ConfluenceProvider.toPath(page._links?.next);
            params = {};
        }

        return results;
    }

    protected getUserName(client: AtlassianClient, users: Map<string, Promise<string>>, accountId?: string): Promise<string> {
        if(!accountId) {
            return Promise.resolve("");
        }

        let name = users.get(accountId);

        if(!name) {
            name = client
                .get<any>(`${CONFLUENCE_WIKI_PATH}/rest/api/user`, {accountId})
                .then((user) => user.displayName || accountId)
                .catch(() => accountId);

            users.set(accountId, name);
        }

        return name;
    }

    protected toAttachments(client: AtlassianClient, items: any[]): KbAttachment[] {
        return assignLocalNames(
            items.map((item) => {
                const link: string = item.downloadLink || item._links?.download || "";

                return {
                    id: String(item.id),
                    filename: item.title,
                    size: item.fileSize || 0,
                    mimeType: item.mediaType || "",
                    url: link.startsWith(CONFLUENCE_WIKI_PATH)
                        ? `${client.baseUrl}${link}`
                        : `${client.baseUrl}${CONFLUENCE_WIKI_PATH}${link}`,
                    mediaId: item.fileId
                };
            })
        );
    }

    protected async getPage(client: AtlassianClient, id: string): Promise<ConfluencePage> {
        const api = `${CONFLUENCE_WIKI_PATH}/api/v2`,
              wikiUrl = `${client.baseUrl}${CONFLUENCE_WIKI_PATH}`,
              users = new Map<string, Promise<string>>();

        const page = await client.get<any>(`${api}/pages/${id}`, CONFLUENCE_ADF_QUERY);

        const [space, labels, attachmentItems, footerItems, inlineItems, childItems] = await Promise.all([
            client.get<any>(`${api}/spaces/${page.spaceId}`),
            this.getAll(client, `${api}/pages/${id}/labels`),
            this.getAll(client, `${api}/pages/${id}/attachments`),
            this.getAll(client, `${api}/pages/${id}/footer-comments`, CONFLUENCE_ADF_QUERY),
            this.getAll(client, `${api}/pages/${id}/inline-comments`, CONFLUENCE_ADF_QUERY),
            this.getAll(client, `${api}/pages/${id}/children`)
        ]);

        const attachments = this.toAttachments(client, attachmentItems),
              renderer = new AdfRenderer(makeMediaResolver(attachments));

        const toComment = async (item: any, kind: ConfluenceComment["kind"]): Promise<ConfluenceComment> => ({
            id: String(item.id),
            kind,
            author: await this.getUserName(client, users, item.version?.authorId) || "Unknown",
            created: formatDate(item.version?.createdAt),
            quote: kind === "inline" ? item.properties?.inlineOriginalSelection : undefined,
            body: renderer.render(ConfluenceProvider.parseBody(item))
        });
        const comments = await Promise.all([
            ...footerItems.map((item) => toComment(item, "footer")),
            ...inlineItems.map((item) => toComment(item, "inline"))
        ]);

        const children: ConfluenceRef[] = childItems.map((item: any) => ({
            id: String(item.id),
            title: item.title,
            url: `${wikiUrl}/pages/viewpage.action?pageId=${item.id}`
        }));

        return {
            id: String(page.id),
            title: page.title || "",
            url: `${page._links?.base || wikiUrl}${page._links?.webui || `/pages/viewpage.action?pageId=${page.id}`}`,
            space: space.key ? `${space.name} (${space.key})` : "",
            author: await this.getUserName(client, users, page.authorId),
            created: formatDate(page.createdAt),
            updated: formatDate(page.version?.createdAt),
            version: page.version?.number || 0,
            labels: labels.map((label: any) => label.name),
            body: renderer.render(ConfluenceProvider.parseBody(page)),
            children,
            comments: comments.sort((a, b) => a.created.localeCompare(b.created)),
            attachments
        };
    }

    private static parseBody(entity: any): AdfRenderer.Node | null {
        const value = entity?.body?.atlas_doc_format?.value;

        if(!value) {
            return null;
        }

        return typeof value === "string" ? JSON.parse(value) : value;
    }

    private static toPath(next?: string): string | undefined {
        if(!next) {
            return undefined;
        }

        return next.startsWith(CONFLUENCE_WIKI_PATH) ? next : `${CONFLUENCE_WIKI_PATH}${next}`;
    }
}
