import {Plugin, PluginConfigService} from "@wocker/core";
import {KbController} from "./controllers/KbController";
import {ConfluenceProvider} from "./providers/ConfluenceProvider";
import {JiraProvider} from "./providers/JiraProvider";
import {TrelloProvider} from "./providers/TrelloProvider";
import {KbAccountRepository} from "./repositories/KbAccountRepository";
import {KbInstanceRepository} from "./repositories/KbInstanceRepository";
import {AtlassianService} from "./services/AtlassianService";
import {AuthService} from "./services/AuthService";
import {KbConfigService} from "./services/KbConfigService";
import {KbService} from "./services/KbService";
import {TrelloService} from "./services/TrelloService";


@Plugin({
    name: "kb",
    controllers: [KbController],
    providers: [
        PluginConfigService,
        KbConfigService,
        JiraProvider,
        ConfluenceProvider,
        TrelloProvider,
        KbAccountRepository,
        KbInstanceRepository,
        AtlassianService,
        TrelloService,
        AuthService,
        KbService
    ]
})
export default class KbPlugin {}
