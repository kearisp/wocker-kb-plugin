import {KbAttachment} from "./KbAttachment";


export type TrelloChecklist = {
    name: string;
    items: {name: string; done: boolean}[];
};

export type TrelloComment = {
    id: string;
    author: string;
    created: string;
    body: string;
};

export type TrelloLink = {
    name: string;
    url: string;
};

export type TrelloCard = {
    id: string;
    shortLink: string;
    url: string;
    title: string;
    board: string;
    list: string;
    labels: string[];
    members: string[];
    due: string;
    dueComplete: boolean;
    archived: boolean;
    updated: string;
    description: string;
    checklists: TrelloChecklist[];
    comments: TrelloComment[];
    links: TrelloLink[];
    attachments: KbAttachment[];
};
