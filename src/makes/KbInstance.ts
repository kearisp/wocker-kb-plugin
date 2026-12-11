import {KbProvider} from "../types/KbProvider";


export class KbInstance {
    public name!: string;
    public provider!: KbProvider;
    public account!: string;

    public constructor(params: Partial<KbInstance.Params> = {}) {
        Object.assign(this, params);
    }

    public getData(): KbInstance.Params {
        return {
            name: this.name,
            provider: this.provider,
            account: this.account
        };
    }
}

export namespace KbInstance {
    export type Params = {
        name: string;
        provider: KbProvider;
        account: string;
    };
}
