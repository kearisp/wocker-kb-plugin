import {CliTable} from "@wocker/prompts";
import {KbAccountType} from "../types/KbAccountType";
import {KbAccount} from "./KbAccount";


export class AccountTable extends CliTable<KbAccount> {
    public constructor() {
        super({
            headers: [
                {
                    label: "Name",
                    name: "name"
                },
                {
                    label: "Login",
                    name: "login"
                },
                {
                    label: "Type",
                    name: "type",
                    format: (type) => KbAccountType.label(type)
                },
                {
                    label: "Url",
                    name: "url"
                }
            ]
        });
    }
}
