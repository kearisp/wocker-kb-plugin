import {ApiClient} from "./ApiClient";
import {TRELLO_API_URL} from "../env";


export class TrelloClient extends ApiClient {
    public constructor(
        protected readonly credentials: TrelloClient.Credentials
    ) {
        super(TRELLO_API_URL);
    }

    protected get loginHint(): string {
        return `Run "ws kb:login ${this.credentials.name}" to update them.`;
    }

    protected async headers(): Promise<Record<string, string>> {
        const {key, token} = this.credentials;

        return {
            Authorization: `OAuth oauth_consumer_key="${key}", oauth_token="${token}"`,
            Accept: "application/json"
        };
    }
}

export namespace TrelloClient {
    export type Credentials = {
        name: string;
        key: string;
        token: string;
    };
}
