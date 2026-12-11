import {describe, it, expect} from "@jest/globals";
import {renderIssueMarkdown} from "./renderIssueMarkdown";
import {JiraIssue} from "../types/JiraIssue";


const issue: JiraIssue = {
    key: "PROJ-1",
    url: "https://acme.atlassian.net/browse/PROJ-1",
    summary: "Fix login",
    status: "In Progress",
    type: "Bug",
    priority: "High",
    assignee: "Kris",
    reporter: "",
    labels: ["auth", "web"],
    created: "2026-01-01 10:00",
    updated: "2026-01-02 11:00",
    description: "Steps to reproduce",
    subtasks: [{key: "PROJ-2", summary: "Sub", status: "To Do"}],
    links: [{key: "PROJ-3", summary: "Other", status: "Done", relation: "blocks"}],
    comments: [{id: "1", author: "Ann", created: "2026-01-02 12:00", body: "Looks good"}],
    attachments: [
        {id: "10", filename: "my shot.png", localName: "my shot.png", size: 2048, mimeType: "image/png", url: "u"}
    ]
};

describe("renderIssueMarkdown", () => {
    it("renders every section in order", () => {
        const result = renderIssueMarkdown(issue);

        expect(result).toBe([
            "# PROJ-1: Fix login",
            [
                "- **URL:** https://acme.atlassian.net/browse/PROJ-1",
                "- **Status:** In Progress",
                "- **Type:** Bug",
                "- **Priority:** High",
                "- **Assignee:** Kris",
                "- **Labels:** auth, web",
                "- **Created:** 2026-01-01 10:00",
                "- **Updated:** 2026-01-02 11:00"
            ].join("\n"),
            "## Description\n\nSteps to reproduce",
            "## Subtasks\n\n- PROJ-2 — Sub (To Do)",
            "## Linked issues\n\n- blocks PROJ-3 — Other (Done)",
            "## Attachments\n\n- [my shot.png](attachments/my%20shot.png) (2.0 KB)",
            "## Comments\n\n### Ann — 2026-01-02 12:00\n\nLooks good"
        ].join("\n\n") + "\n");
    });

    it("leaves out empty sections", () => {
        const result = renderIssueMarkdown({
            ...issue,
            description: "",
            subtasks: [],
            links: [],
            comments: [],
            attachments: []
        });

        expect(result).not.toContain("## ");
        expect(result.startsWith("# PROJ-1: Fix login\n\n- **URL:**")).toBe(true);
    });
});
