import {Injectable} from "@wocker/core";
import {KbProviderContract} from "../types/KbProviderContract";
import {KbAccount} from "../makes/KbAccount";
import {TrelloService} from "../services/TrelloService";
import {TrelloClient} from "../clients/TrelloClient";
import {KbAttachment} from "../types/KbAttachment";
import {TrelloCard, TrelloComment} from "../types/TrelloCard";
import {
    assignLocalNames,
    formatDate,
    makeDocumentName,
    parseCardId,
    renderCardMarkdown,
    rewriteAttachmentUrls
} from "../utils";
import {TRELLO_CARD_QUERY, TRELLO_COMMENTS_PAGE_SIZE} from "../env";


@Injectable()
export class TrelloProvider extends KbProviderContract {
    public constructor(
        protected readonly trelloService: TrelloService
    ) {
        super();
    }

    public async fetch(account: KbAccount, page: string): Promise<KbProviderContract.Document | null> {
        const client = this.trelloService.client(account),
              card = await this.getCard(client, parseCardId(page));

        return {
            id: card.id,
            name: makeDocumentName(card.shortLink, card.title),
            content: renderCardMarkdown(card),
            attachments: card.attachments.map((attachment) => {
                return {
                    name: attachment.localName,
                    size: attachment.size,
                    download: (target) => client.download(attachment.url, target, attachment.filename)
                };
            })
        };
    }

    public async list(account: KbAccount): Promise<KbProviderContract.Page> {
        const cards = await this.trelloService.client(account).get<any[]>("/1/members/me/cards", {
            fields: "id"
        });

        return {
            items: cards.map((card) => card.id)
        };
    }

    protected async getComments(client: TrelloClient, cardId: string): Promise<any[]> {
        const comments: any[] = [];

        let before: string | undefined;

        while(true) {
            const page = await client.get<any[]>(`/1/cards/${cardId}/actions`, {
                filter: "commentCard",
                limit: TRELLO_COMMENTS_PAGE_SIZE,
                ...before ? {before} : {}
            });

            comments.push(...page);

            if(page.length < TRELLO_COMMENTS_PAGE_SIZE) {
                return comments;
            }

            before = page[page.length - 1].id;
        }
    }

    protected async getCard(client: TrelloClient, id: string): Promise<TrelloCard> {
        const card = await client.get<any>(`/1/cards/${id}`, TRELLO_CARD_QUERY);
        const comments = await this.getComments(client, card.id);

        const uploads: KbAttachment[] = assignLocalNames(
            (card.attachments || [])
                .filter((item: any) => item.isUpload)
                .map((item: any) => {
                    return {
                        id: String(item.id),
                        filename: item.fileName || item.name,
                        size: item.bytes || 0,
                        mimeType: item.mimeType || "",
                        url: item.url
                    };
                })
        );
        const rewrite = (text: string): string => rewriteAttachmentUrls(text || "", uploads);

        return {
            id: card.id,
            shortLink: card.shortLink,
            url: card.url,
            title: card.name || "",
            board: card.board?.name || "",
            list: card.list?.name || "",
            labels: (card.labels || []).map((label: any) => label.name || label.color).filter(Boolean),
            members: (card.members || []).map((member: any) => member.fullName || member.username),
            due: formatDate(card.due),
            dueComplete: !!card.dueComplete,
            archived: !!card.closed,
            updated: formatDate(card.dateLastActivity),
            description: rewrite(card.desc),
            checklists: (card.checklists || [])
                .sort((a: any, b: any) => a.pos - b.pos)
                .map((checklist: any) => ({
                    name: checklist.name,
                    items: (checklist.checkItems || [])
                        .sort((a: any, b: any) => a.pos - b.pos)
                        .map((item: any) => ({name: item.name, done: item.state === "complete"}))
                })),
            comments: comments
                .map((action: any): TrelloComment => ({
                    id: action.id,
                    author: action.memberCreator?.fullName || action.memberCreator?.username || "Unknown",
                    created: formatDate(action.date),
                    body: rewrite(action.data?.text)
                }))
                .reverse(),
            links: (card.attachments || [])
                .filter((item: any) => !item.isUpload)
                .map((item: any) => ({name: item.name || item.url, url: item.url})),
            attachments: uploads
        };
    }
}
