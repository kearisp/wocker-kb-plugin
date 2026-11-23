import {Injectable} from "@wocker/core";
import {promptInput, promptSelect} from "@wocker/prompts";
import {KbAccountRepository} from "../repositories/KbAccountRepository";
import {KbAccount} from "../makes/KbAccount";
import {KbAccountType} from "../types/KbAccountType";
import {KbProvider} from "../types/KbProvider";
import {validateName} from "../utils";
import {NEW_ACCOUNT_OPTION, TRELLO_AUTHORIZE_QUERY, TRELLO_AUTHORIZE_URL} from "../env";


@Injectable()
export class AuthService {
    public constructor(
        protected readonly accountRepository: KbAccountRepository
    ) {}

    public async auth(params: Partial<KbAccount.Params> = {}): Promise<KbAccount> {
        let name = params.name,
            type = params.type,
            account: KbAccount | undefined;

        if(name) {
            const error = validateName(name);

            if(error !== true) {
                console.info(error);
                name = undefined;
            }
        }

        if(type && !KbAccountType.values().includes(type)) {
            console.info(`Knowledgebase account type "${type}" not found`);
            type = undefined;
        }

        if(name) {
            account = await this.accountRepository.get(name);
        }
        else {
            account = await this.selectAccount();
            name = account ? account.name : await this.askName();
        }

        if(account && type && type !== account.type) {
            throw new Error(`Account "${account.name}" is of the "${account.type}" type`);
        }

        if(!type) {
            type = account?.type || await this.selectType();
        }

        const result = await this.authorize(type, {
            ...params,
            name,
            type
        }, account);

        await this.accountRepository.save(result);

        return result;
    }

    public async resolveAccount(provider: KbProvider, name?: string): Promise<KbAccount> {
        if(name) {
            const error = validateName(name);

            if(error !== true) {
                console.info(error);
                name = undefined;
            }
        }

        if(name) {
            const account = await this.accountRepository.get(name);

            if(!account) {
                return this.auth({
                    name,
                    type: await this.selectType(provider)
                });
            }

            if(!KbAccountType.supportedProviders(account.type).includes(provider)) {
                throw new Error(`Account "${name}" is of the "${account.type}" type, which does not support the "${provider}" provider`);
            }

            return account;
        }

        const selected = await this.selectAccount(provider);

        if(selected) {
            return selected;
        }

        const accountName = await this.askName();

        return this.auth({
            name: accountName,
            type: await this.selectType(provider)
        });
    }

    protected async authorize(type: KbAccountType, params: Partial<KbAccount.Params>, account?: KbAccount): Promise<KbAccount> {
        switch(type) {
            case KbAccountType.ATLASSIAN:
                return this.authorizeAtlassian(params, account);

            case KbAccountType.TRELLO:
                return this.authorizeTrello(params, account);

            default:
                throw new Error(`Knowledgebase account type "${type}" not found`);
        }
    }

    protected async authorizeAtlassian(params: Partial<KbAccount.Params>, account?: KbAccount): Promise<KbAccount> {
        const url = params.url || await promptInput({
            message: "Atlassian site URL",
            required: true,
            // TODO: Validate url
            // validate:
            default: account?.url
        });

        const login = params.login || await promptInput({
            message: "Email",
            required: true,
            // TODO: Validate email
            // validate:
            default: account?.login
        });

        const token = params.token || await promptInput({
            message: account?.token ? "Token (leave empty to keep the current one)" : "Token",
            type: "password",
            required: !account?.token
        }) || account?.token;

        return new KbAccount({
            name: params.name || account?.name,
            type: KbAccountType.ATLASSIAN,
            url,
            login,
            token
        });
    }

    protected async authorizeTrello(params: Partial<KbAccount.Params>, account?: KbAccount): Promise<KbAccount> {
        const key = params.login || await promptInput({
            message: "Trello API key",
            required: true,
            default: account?.login
        });

        if(!params.token) {
            const query = new URLSearchParams({key, ...TRELLO_AUTHORIZE_QUERY});

            console.info(`Create a token: ${TRELLO_AUTHORIZE_URL}?${query}`);
        }

        const token = params.token || await promptInput({
            message: account?.token ? "Token (leave empty to keep the current one)" : "Token",
            type: "password",
            required: !account?.token
        }) || account?.token;

        return new KbAccount({
            name: params.name || account?.name,
            type: KbAccountType.TRELLO,
            login: key,
            token
        });
    }

    protected async askName(): Promise<string> {
        return promptInput({
            message: "Account name",
            required: "Account name is required",
            validate: (value?: string) => {
                if(value && this.accountRepository.has(value)) {
                    return `Account "${value}" already exists`;
                }

                return validateName(value);
            }
        });
    }

    protected async selectType(provider?: KbProvider): Promise<KbAccountType> {
        const types = KbAccountType.values().filter((type) => {
            return !provider || KbAccountType.supportedProviders(type).includes(provider);
        });

        if(types.length === 0) {
            throw new Error(`No account type supports the "${provider}" provider`);
        }

        if(types.length === 1) {
            return types[0];
        }

        return promptSelect<KbAccountType>({
            message: "Account type",
            required: true,
            options: types.map((type) => {
                return {
                    label: KbAccountType.label(type),
                    value: type
                };
            })
        });
    }

    protected async selectAccount(provider?: KbProvider): Promise<KbAccount | undefined> {
        const accounts = (await this.accountRepository.list()).filter((account) => {
            return !provider || KbAccountType.supportedProviders(account.type).includes(provider);
        });

        if(accounts.length === 0) {
            return undefined;
        }

        const name = await promptSelect<string>({
            message: "Account",
            required: true,
            options: [
                ...accounts.map((account) => {
                    return {
                        label: `${account.name} (${[KbAccountType.label(account.type), account.url].filter(Boolean).join(", ")})`,
                        value: account.name
                    };
                }),
                {label: "New account", value: NEW_ACCOUNT_OPTION}
            ]
        });

        if(name === NEW_ACCOUNT_OPTION) {
            return undefined;
        }

        return accounts.find((account) => account.name === name);
    }
}
