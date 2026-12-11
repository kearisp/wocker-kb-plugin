import {Injectable} from "@wocker/core";
import {KbConfig} from "../makes/KbConfig";
import {KbInstance} from "../makes/KbInstance";
import {KbProvider} from "../types/KbProvider";
import {KbConfigService} from "../services/KbConfigService";


@Injectable()
export class KbInstanceRepository {
    public constructor(
        protected readonly configService: KbConfigService
    ) {}

    public get config(): KbConfig {
        return this.configService.config;
    }

    public has(name: string): boolean {
        return this.config.instances.some((instance) => instance.name === name);
    }

    public get(name: string): KbInstance | undefined {
        const data = this.config.instances.find((instance) => instance.name === name);

        return data ? new KbInstance(data) : undefined;
    }

    public list(params: Partial<KbInstanceRepository.ListParams> = {}): KbInstance[] {
        const {
            name,
            provider,
            account
        } = params;

        return this.config.instances
            .filter((instance) => {
                if(name && !(Array.isArray(name) ? name : [name]).includes(instance.name)) {
                    return false;
                }

                if(provider && instance.provider !== provider) {
                    return false;
                }

                if(account && instance.account !== account) {
                    return false;
                }

                return true;
            })
            .map((instance) => new KbInstance(instance));
    }

    public save(instance: KbInstance): void {
        const data = instance.getData();

        // Items read from the config are detached copies, so changes only persist by replacing the whole array.
        this.config.instances = this.has(instance.name)
            ? this.config.instances.map((i) => i.name === instance.name ? data : i)
            : this.config.instances.concat(data);

        this.config.save();
    }
}

export namespace KbInstanceRepository {
    export type ListParams = {
        name: string | string[];
        provider: KbProvider;
        account: string;
    };
}
