import {Writable} from "stream";
import {KbAccount} from "../makes/KbAccount";


export abstract class KbProviderContract {
    public abstract fetch(account: KbAccount, page: string): Promise<KbProviderContract.Document | null>;
    public abstract list(account: KbAccount, params?: KbProviderContract.ListParams): Promise<KbProviderContract.Page>;
}

export namespace KbProviderContract {
    export type ListParams = {
        cursor?: string;
    };

    export type Page = {
        items: string[];
        next?: string;
    };

    export type Attachment = {
        name: string;
        size: number;
        download(target: Writable): Promise<void>;
    };

    export type Document = {
        id: string;
        name: string;
        content: string;
        attachments: Attachment[];
    };
}
