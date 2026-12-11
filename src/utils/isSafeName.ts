import {SAFE_NAME_MAX_LENGTH, UNSAFE_NAME_CHARS} from "../env";


export const isSafeName = (name: unknown): name is string => {
    return typeof name === "string"
        && name.length > 0
        && name.length <= SAFE_NAME_MAX_LENGTH
        && !name.startsWith(".")
        && !UNSAFE_NAME_CHARS.test(name);
};
