import {
    JsonEditor,
    FileSystem
} from "@wocker/core";
import {PULL_MANIFEST} from "../env";
import {isSafeName} from "../utils";


export abstract class PullManifest extends JsonEditor<PullManifest.Params> {
    protected constructor(content: string) {
        super(content, {
            "": ["documents"]
        });
    }

    public get documents(): PullManifest.Entry[] {
        return this.createProxy(["documents"], {
            isArray: true
        });
    }

    public set documents(documents: PullManifest.Entry[] | undefined) {
        this.set(["documents"], documents);
    }

    public list(): PullManifest.Entry[] {
        const documents = this.get(["documents"]);

        if(!Array.isArray(documents)) {
            return [];
        }

        return documents
            .filter((item) => item && typeof item.id === "string" && isSafeName(item.name))
            .map((item) => ({
                id: item.id,
                name: item.name
            }));
    }

    public add(entry: PullManifest.Entry): void {
        const entries = this.list();

        if(entries.some((item) => PullManifest.isSame(item, entry))) {
            return;
        }

        this.documents.push({
            id: entry.id,
            name: entry.name
        });
    }

    public remove(entry: PullManifest.Entry): void {
        this.documents = this.list().filter((item) => !PullManifest.isSame(item, entry));
    }

    public abstract save(): void;

    public static isSame(a: PullManifest.Entry, b: PullManifest.Entry): boolean {
        return a.id === b.id && a.name === b.name;
    }

    public static make(fs: FileSystem, path = PULL_MANIFEST): PullManifest {
        let content = "{}";

        if(fs.exists(path)) {
            try {
                const data = fs.readFile(path).toString(),
                      parsed = JSON.parse(data);

                if(parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                    content = data;
                }
            }
            catch(err) {
                //
            }
        }

        return new class extends this {
            public save(): void {
                if(!this.isDirty()) {
                    return;
                }

                fs.mkdir("", {
                    recursive: true
                });
                fs.writeFile(path, this.toString());
            }
        }(content);
    }
}

export namespace PullManifest {
    export type Entry = {
        id: string;
        name: string;
    };

    export type Params = {
        documents?: Entry[];
    };
}
