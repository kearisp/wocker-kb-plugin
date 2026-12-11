import {CliTable} from "@wocker/prompts";
import {KbProvider} from "../types/KbProvider";
import {KbInstance} from "./KbInstance";


export class InstanceTable extends CliTable<KbInstance> {
    public constructor() {
        super({
            headers: [
                {
                    label: "Name",
                    name: "name"
                },
                {
                    label: "Provider",
                    name: "provider",
                    format: (provider) => KbProvider.label(provider)
                },
                {
                    label: "Account",
                    name: "account"
                }
            ]
        });
    }
}
