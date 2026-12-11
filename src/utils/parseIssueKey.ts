import {URL_ORIGIN} from "../env";


export const parseIssueKey = (input: string): string => {
    const match = input.replace(URL_ORIGIN, "").match(/[A-Za-z][A-Za-z0-9_]*-\d+/);

    if(!match) {
        throw new Error(`Cannot find an issue key (like PROJ-123) in "${input}"`);
    }

    return match[0].toUpperCase();
};
