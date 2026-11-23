import {KbAttachment} from "./KbAttachment";


export type ConfluenceRef = {
    id: string;
    title: string;
    url: string;
};

export type ConfluenceComment = {
    id: string;
    kind: "footer" | "inline";
    author: string;
    created: string;
    quote?: string;
    body: string;
};

export type ConfluencePage = {
    id: string;
    title: string;
    url: string;
    space: string;
    author: string;
    created: string;
    updated: string;
    version: number;
    labels: string[];
    body: string;
    children: ConfluenceRef[];
    comments: ConfluenceComment[];
    attachments: KbAttachment[];
};
