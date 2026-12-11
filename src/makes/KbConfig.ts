import {
    JsonEditor,
    FileSystem
} from "@wocker/core";
import {KbAccount} from "./KbAccount";
import {KbInstance} from "./KbInstance";


export abstract class KbConfig extends JsonEditor<KbConfig.Params> {
    protected constructor(content: string) {
        super(content, {
            "": ["accounts", "instances"]
        });
    }

    public get accounts(): KbAccount.PublicParams[] {
        return this.createProxy(["accounts"], {
            isArray: true
        });
    }

    public set accounts(accounts: KbAccount.PublicParams[] | undefined) {
        this.set(["accounts"], accounts);
    }

    public get instances(): KbInstance.Params[] {
        return this.createProxy(["instances"], {
            isArray: true
        });
    }

    public set instances(instances: KbInstance.Params[] | undefined) {
        this.set(["instances"], instances);
    }

    public abstract save(): void;

    public static make(fs: FileSystem, configPath = "config.json"): KbConfig {
        let content = fs.exists(configPath)
            ? fs.readFile(configPath)
            : "{}";

        return new class extends this {
            public save(): void {
                if(!fs.exists()) {
                    fs.mkdir("", {
                        recursive: true
                    });
                }

                fs.writeFile(configPath, this.toString());
            }
        }(content.toString());
    }
}

namespace KbConfig {
    export type Params = {
        accounts?: KbAccount.PublicParams[];
        instances?: KbInstance.Params[];
    };
}
