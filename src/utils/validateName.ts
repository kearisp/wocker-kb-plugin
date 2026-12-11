import {ValidationRule} from "@wocker/prompts";
import {NAME_PATTERN} from "../env";


export const validateName: ValidationRule<unknown> = (name) => {
    if(typeof name !== "string" || !name || !NAME_PATTERN.test(name)) {
        return "Name can contain only letters, digits, \"_\", \".\" and \"-\" and cannot consist of dots only";
    }

    return true;
};
