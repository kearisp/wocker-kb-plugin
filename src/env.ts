export const INSTANCES_META_KEY = "kb.instances";
export const PATH_META_KEY = "kb.dataPath";
export const DEFAULT_PATH = ".ai";
export const PULL_MANIFEST = ".pull.json";
export const ATTACHMENTS_DIR = "attachments";
export const CLEAR_PAGE_SIZE = 10;

export const NEW_ACCOUNT_OPTION = "@___NEW___";
export const NAME_PATTERN = /^(?!\.+$)[\w.-]+$/;
export const SAFE_NAME_MAX_LENGTH = 200;
export const SLUG_MAX_LENGTH = 60;
export const UNSAFE_NAME_CHARS = /[\\/\u0000-\u001f]/;
export const URL_ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i;

export const ADF_INLINE_TYPES = [
    "hardBreak",
    "mention",
    "emoji",
    "inlineCard",
    "status",
    "date",
    "mediaInline",
    "inlineExtension"
];

export const JIRA_ISSUE_FIELDS = [
    "summary",
    "description",
    "status",
    "issuetype",
    "priority",
    "assignee",
    "reporter",
    "labels",
    "created",
    "updated",
    "attachment",
    "subtasks",
    "issuelinks"
];
export const JIRA_COMMENTS_PAGE_SIZE = 100;
export const JIRA_SEARCH_PAGE_SIZE = 100;
export const JIRA_PULL_JQL = "assignee = currentUser() AND statusCategory != Done";

export const CONFLUENCE_WIKI_PATH = "/wiki";
export const CONFLUENCE_ADF_QUERY = {"body-format": "atlas_doc_format"};
export const CONFLUENCE_SEARCH_PATH = "/wiki/rest/api/content/search";
export const CONFLUENCE_SEARCH_PAGE_SIZE = 50;
export const CONFLUENCE_PULL_CQL = "type = page AND favourite = currentUser()";

export const TRELLO_API_URL = "https://api.trello.com";
export const TRELLO_AUTHORIZE_URL = "https://trello.com/1/authorize";
export const TRELLO_AUTHORIZE_QUERY = {
    name: "Wocker",
    scope: "read",
    expiration: "never",
    response_type: "token"
};
export const TRELLO_COMMENTS_PAGE_SIZE = 1000;
export const TRELLO_CARD_QUERY = {
    fields: "name,desc,url,shortLink,due,dueComplete,dateLastActivity,closed,labels",
    members: "true",
    member_fields: "fullName,username",
    list: "true",
    list_fields: "name",
    board: "true",
    board_fields: "name",
    attachments: "true",
    attachment_fields: "all",
    checklists: "all"
};
