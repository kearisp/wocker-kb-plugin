export const encodeLinkPath = (path: string): string => {
    return encodeURI(path).replace(/\(/g, "%28").replace(/\)/g, "%29");
};
