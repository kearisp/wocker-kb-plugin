import {Injectable, PluginConfigService} from "@wocker/core";
import {KbConfig} from "../makes/KbConfig";


@Injectable()
export class KbConfigService {
    protected _config?: KbConfig;

    public constructor(
        protected readonly pluginConfigService: PluginConfigService
    ) {}

    public get config(): KbConfig {
        if(!this._config) {
            this._config = KbConfig.make(this.pluginConfigService.fs);
        }

        return this._config;
    }
}
