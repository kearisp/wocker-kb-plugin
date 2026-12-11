import {KbAttachment} from "./KbAttachment";


export type JiraIssueRef = {
    key: string;
    summary: string;
    status: string;
    relation?: string;
};

export type JiraComment = {
    id: string;
    author: string;
    created: string;
    body: string;
};

export type JiraIssue = {
    key: string;
    url: string;
    summary: string;
    status: string;
    type: string;
    priority: string;
    assignee: string;
    reporter: string;
    labels: string[];
    created: string;
    updated: string;
    description: string;
    subtasks: JiraIssueRef[];
    links: JiraIssueRef[];
    comments: JiraComment[];
    attachments: KbAttachment[];
};
