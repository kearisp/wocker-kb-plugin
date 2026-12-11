import {SLUG_MAX_LENGTH} from "../env";


export const slugify = (title: string): string => {
    const slug = title
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, SLUG_MAX_LENGTH)
        .replace(/-+$/g, "");

    return slug || "page";
};

export const makeDocumentName = (id: string, title: string): string => {
    return `${id}-${slugify(title)}`;
};
