import {Injectable} from "@wocker/core";
import {KbProviderContract} from "../types/KbProviderContract";
import {KbAccount} from "../makes/KbAccount";
import {KbAccountRepository} from "../repositories/KbAccountRepository";
import {AtlassianService} from "../services/AtlassianService";
import {AtlassianClient} from "../clients/AtlassianClient";
import {AdfRenderer} from "../makes/AdfRenderer";
import {JiraComment, JiraIssue, JiraIssueRef} from "../types/JiraIssue";
import {KbAttachment} from "../types/KbAttachment";
import {
    assignLocalNames,
    formatDate,
    makeMediaResolver,
    parseIssueKey,
    renderIssueMarkdown
} from "../utils";
import {
    JIRA_COMMENTS_PAGE_SIZE,
    JIRA_ISSUE_FIELDS,
    JIRA_PULL_JQL,
    JIRA_SEARCH_PAGE_SIZE
} from "../env";


@Injectable()
export class JiraProvider extends KbProviderContract {
    public constructor(
        protected readonly atlassianService: AtlassianService,
        protected readonly accountRepository: KbAccountRepository
    ) {
        super();
    }

    public async fetch(account: KbAccount, page: string): Promise<KbProviderContract.Document | null> {
        const client = this.atlassianService.client(account),
              issue = await this.getIssue(client, parseIssueKey(page));

        return {
            id: issue.key,
            name: issue.key,
            content: renderIssueMarkdown(issue),
            attachments: issue.attachments.map((attachment) => ({
                name: attachment.localName,
                size: attachment.size,
                download: (target) => client.download(attachment.url, target, attachment.filename)
            }))
        };
    }

    public async list(account: KbAccount, params: KbProviderContract.ListParams = {}): Promise<KbProviderContract.Page> {
        const page = await this.atlassianService.client(account).get<any>("/rest/api/3/search/jql", {
            jql: JIRA_PULL_JQL,
            fields: "key",
            maxResults: JIRA_SEARCH_PAGE_SIZE,
            ...params.cursor ? {nextPageToken: params.cursor} : {}
        });

        return {
            items: (page.issues || []).map((issue: any) => issue.key),
            next: page.isLast ? undefined : page.nextPageToken
        };
    }

    protected async getComments(client: AtlassianClient, key: string): Promise<any[]> {
        const comments: any[] = [];

        let startAt = 0;

        while(true) {
            const page = await client.get<any>(`/rest/api/3/issue/${key}/comment`, {
                startAt,
                maxResults: JIRA_COMMENTS_PAGE_SIZE,
                orderBy: "created"
            });

            comments.push(...page.comments || []);
            startAt += (page.comments || []).length;

            if(!page.comments?.length || startAt >= page.total) {
                return comments;
            }
        }
    }

    protected async getIssue(client: AtlassianClient, key: string): Promise<JiraIssue> {
        const issue = await client.get<any>(`/rest/api/3/issue/${key}`, {
            fields: JIRA_ISSUE_FIELDS.join(",")
        });
        const comments = await this.getComments(client, key),
              fields = issue.fields || {};

        const attachments: KbAttachment[] = assignLocalNames(
            (fields.attachment || []).map((item: any) => ({
                id: String(item.id),
                filename: item.filename,
                size: item.size || 0,
                mimeType: item.mimeType || "",
                url: item.content
            }))
        );
        const renderer = new AdfRenderer(makeMediaResolver(attachments));

        return {
            key: issue.key,
            url: `${client.baseUrl}/browse/${issue.key}`,
            summary: fields.summary || "",
            status: fields.status?.name || "",
            type: fields.issuetype?.name || "",
            priority: fields.priority?.name || "",
            assignee: fields.assignee?.displayName || "",
            reporter: fields.reporter?.displayName || "",
            labels: fields.labels || [],
            created: formatDate(fields.created),
            updated: formatDate(fields.updated),
            description: renderer.render(fields.description as AdfRenderer.Node | null),
            subtasks: (fields.subtasks || []).map((item: any) => JiraProvider.toRef(item)),
            links: (fields.issuelinks || []).map((link: any): JiraIssueRef => {
                return link.outwardIssue
                    ? JiraProvider.toRef(link.outwardIssue, link.type?.outward)
                    : JiraProvider.toRef(link.inwardIssue, link.type?.inward);
            }),
            comments: comments.map((comment: any): JiraComment => ({
                id: String(comment.id),
                author: comment.author?.displayName || "Unknown",
                created: formatDate(comment.created),
                body: renderer.render(comment.body as AdfRenderer.Node | null)
            })),
            attachments
        };
    }

    private static toRef(issue: any, relation?: string): JiraIssueRef {
        return {
            key: issue.key,
            summary: issue.fields?.summary || "",
            status: issue.fields?.status?.name || "",
            relation
        };
    }
}
