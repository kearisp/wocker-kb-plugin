import {Injectable} from "@wocker/core";
import {TrelloClient} from "../clients/TrelloClient";
import {KbAccount} from "../makes/KbAccount";


@Injectable()
export class TrelloService {
    public client(account: KbAccount): TrelloClient {
        const {name, login, token} = account;

        if(!login || !token) {
            throw new Error(`Account "${name}" has no credentials. Run "ws kb:login ${name}"`);
        }

        return new TrelloClient({name, key: login, token});
    }
}
