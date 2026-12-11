import {ApiClient} from "./ApiClient";


export class AtlassianClient extends ApiClient {
    public constructor(
        protected readonly credentials: AtlassianClient.Credentials
    ) {
        super(credentials.url);
    }

    protected get loginHint(): string {
        return `Run "ws kb:login ${this.credentials.name}" to update them.`;
    }

    protected async headers(): Promise<Record<string, string>> {
        const {login, token} = this.credentials;

        return {
            Authorization: `Basic ${Buffer.from(`${login}:${token}`).toString("base64")}`,
            Accept: "application/json"
        };
    }
}

export namespace AtlassianClient {
    export type Credentials = {
        name: string;
        url: string;
        login: string;
        token: string;
    };
}
