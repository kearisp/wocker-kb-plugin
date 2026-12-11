import {Injectable} from "@wocker/core";
import {AtlassianClient} from "../clients/AtlassianClient";
import {KbAccount} from "../makes/KbAccount";


@Injectable()
export class AtlassianService {
    public client(account: KbAccount): AtlassianClient {
        const {name, url, login, token} = account;

        if(!url || !login || !token) {
            throw new Error(`Account "${name}" has no credentials. Run "ws kb:login ${name}"`);
        }

        return new AtlassianClient({name, url, login, token});
    }
}
