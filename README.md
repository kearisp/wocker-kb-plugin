# @wocker/kb-plugin

[![npm version](https://img.shields.io/npm/v/@wocker/kb-plugin.svg)](https://www.npmjs.com/package/@wocker/kb-plugin)
[![Publish](https://github.com/kearisp/wocker-kb-plugin/actions/workflows/publish-latest.yml/badge.svg?event=release)](https://github.com/kearisp/wocker-kb-plugin/actions/workflows/publish-latest.yml)
[![License](https://img.shields.io/npm/l/@wocker/kb-plugin)](https://github.com/kearisp/wocker-kb-plugin/blob/master/LICENSE)

[![npm total downloads](https://img.shields.io/npm/dt/@wocker/kb-plugin.svg)](https://www.npmjs.com/package/@wocker/kb-plugin)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@wocker/kb-plugin)](https://bundlephobia.com/package/@wocker/kb-plugin)
![Coverage](https://gist.githubusercontent.com/kearisp/f17f46c6332ea3bb043f27b0bddefa9f/raw/coverage-wocker-kb-plugin-latest.svg)

Knowledge base (**kb**) plugin for wocker. It downloads Jira issues, Confluence pages and Trello cards,
with their attachments, as markdown into the project, so that they can be read offline or given to an AI
agent as context.

> Alpha: the commands and the layout of the files may still change.

There are three things to know about:

- an **account** holds the credentials: an Atlassian account (Jira and Confluence) or a Trello one;
- an **instance** is one knowledge base, of one **provider**, read with one account;
- a **project** links the instances it needs and keeps their files in one directory.

| Provider     | Account type | `kb:pull` downloads                                  | `kb:fetch` takes                                    |
|--------------|--------------|------------------------------------------------------|-----------------------------------------------------|
| `jira`       | `atlassian`  | issues assigned to you that are not done             | an issue key (`PROJ-123`) or its URL                |
| `confluence` | `atlassian`  | pages you marked as favourites                       | a page id, a page URL or a short link (`/wiki/x/…`) |
| `trello`     | `trello`     | cards you are a member of                            | a card URL, its short link or its id                |

## Getting started

```bash
ws kb:login work --type atlassian --url https://example.atlassian.net --login me@example.com
ws kb:create tasks --provider jira --account work
ws kb:link tasks --path .ai
ws kb:pull
```

Every argument that is left out is asked for in the terminal.

## Commands

```bash
ws kb:login [account] [--type atlassian|trello] [--url <site>] [--login <email|key>]
ws kb:accounts
ws kb:create [instance] [--provider jira|confluence|trello] [--account <account>]
ws kb:ls [--provider jira|confluence|trello]
ws kb:link [instance] [--path <dir>] [--name <project>]
ws kb:fetch [instance] [page] [--name <project>]
ws kb:pull [instance] [--clear] [--yes] [--name <project>]
```

### Accounts

`kb:login` creates an account, or updates an existing one. The token is always asked for in the terminal and
is kept in the wocker keystore, not in the config; when an account is updated, an empty answer keeps the
current token.

- **Atlassian**: the site URL, the email and an
  [API token](https://id.atlassian.com/manage-profile/security/api-tokens).
- **Trello**: the API key (`--login`) and a token. Without a token `kb:login` prints the link that
  creates one with read access for that key.

`kb:create` with an account that does not exist creates that account first.

### Linking a project

`kb:link` adds an instance to the current project (or the one given with `--name`) and sets the directory for
the files, `.ai` by default. There is one directory for all the instances of a project, and it has to be inside
the project. The files of every instance go to a directory of its own:

```
.ai/
  tasks/
    .pull.json
    PROJ-123/
      PROJ-123.md
      attachments/
```

### Downloading

`kb:fetch` downloads one document from a linked instance. With no instance, the only linked one is used, or
you are asked to pick one.

`kb:pull` downloads all the documents from every linked instance, or from the one that is given. A document
that was downloaded before is overwritten. The ones it has downloaded are written to `.pull.json`, so with
`--clear` it offers to delete the ones that are no longer on the list (an issue that is done or assigned to
someone else, for example). `--yes` deletes all of them without asking, and it is required without a
terminal. When the list could not be read to the end, nothing is deleted.

## Config

`<data dir>/plugins/kb/config.json`:

```json
{
    "accounts": [
        {"name": "work", "type": "atlassian", "url": "https://example.atlassian.net", "login": "me@example.com"},
        {"name": "boards", "type": "trello", "login": "<api key>"}
    ],
    "instances": [
        {"name": "tasks", "provider": "jira", "account": "work"},
        {"name": "wiki", "provider": "confluence", "account": "work"},
        {"name": "cards", "provider": "trello", "account": "boards"}
    ]
}
```

The linked instances and the directory are stored in the project config.
