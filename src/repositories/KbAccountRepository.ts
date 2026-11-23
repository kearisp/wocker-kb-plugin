import {Injectable, KeystoreService} from "@wocker/core";
import {KbConfig} from "../makes/KbConfig";
import {KbAccountType} from "../types/KbAccountType";
import {KbAccount} from "../makes/KbAccount";
import {KbConfigService} from "../services/KbConfigService";


@Injectable()
export class KbAccountRepository {
    public constructor(
        protected readonly keystoreService: KeystoreService,
        protected readonly configService: KbConfigService
    ) {}

    public get config(): KbConfig {
        return this.configService.config;
    }

    public has(name: string): boolean {
        return this.config.accounts.some((account) => account.name === name);
    }

    public async get(name: string): Promise<KbAccount | undefined> {
        const data = this.config.accounts.find((account) => account.name === name);

        if(!data) {
            return undefined;
        }

        return new KbAccount({
            ...data,
            token: await this.keystoreService.get(KbAccount.getTokenKey(data))
        });
    }

    public async list(params: Partial<KbAccountRepository.ListParams> = {}) {
        const {
            name,
            login,
            type
        } = params;

        const accounts = this.config.accounts.filter((account) => {
            if(name && !(Array.isArray(name) ? name : [name]).includes(account.name)) {
                return false;
            }

            if(login && account.login !== login) {
                return false;
            }

            if(type && account.type !== type) {
                return false;
            }

            return true;
        }).map(async (account) => {
            return new KbAccount({
                ...account,
                token: await this.keystoreService.get(KbAccount.getTokenKey(account))
            });
        });

        return Promise.all(accounts);
    }

    public async save(account: KbAccount) {
        const data = account.getData();

        // Items read from the config are detached copies, so changes only persist by replacing the whole array.
        this.config.accounts = this.has(account.name)
            ? this.config.accounts.map((a) => a.name === account.name ? data : a)
            : this.config.accounts.concat(data);

        this.config.save();

        if(account.token) {
            await this.keystoreService.set(account.tokenKey, account.token);
        }
    }
}

export namespace KbAccountRepository {
    export type ListParams = {
        name: string | string[];
        login: string;
        type: KbAccountType;
    };
}
