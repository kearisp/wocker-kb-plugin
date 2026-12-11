import {KbAccountType} from "../types/KbAccountType";


export class KbAccount {
    public name!: string;
    public login?: string;
    public type!: KbAccountType;
    public url?: string;
    public token?: string;

    public constructor(params: Partial<KbAccount.Params> = {}) {
        Object.assign(this, params);
    }

    public get tokenKey(): string {
        return KbAccount.getTokenKey({
            name: this.name
        });
    }

    public getData(): KbAccount.PublicParams {
        return {
            name: this.name,
            login: this.login!,
            type: this.type as KbAccountType,
            url: this.url!
        };
    }

    public static getTokenKey(params: Pick<KbAccount.PublicParams, "name">) {
        return `kb:token:${params.name}`;
    }
}

export namespace KbAccount {
    export type PublicParams = {
        name: string;
        login: string;
        url: string;
        type: KbAccountType;
    };

    export type Params = PublicParams & {
        token: string;
    };
}
