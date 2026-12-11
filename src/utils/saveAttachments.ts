import {FileSystem} from "@wocker/core";
import {KbProviderContract} from "../types/KbProviderContract";
import {isSafeName} from "./isSafeName";


export type SaveAttachmentsResult = {
    downloaded: number;
    skipped: number;
    failed: string[];
};

export const saveAttachments = async (
    fs: FileSystem,
    attachments: KbProviderContract.Attachment[]
): Promise<SaveAttachmentsResult> => {
    const result: SaveAttachmentsResult = {
        downloaded: 0,
        skipped: 0,
        failed: []
    };

    if(attachments.length > 0) {
        fs.mkdir("", {
            recursive: true
        });
    }

    for(const attachment of attachments) {
        if(!isSafeName(attachment.name)) {
            result.failed.push(`${attachment.name}: cannot be used as a file name`);
            continue;
        }

        if(fs.exists(attachment.name) && fs.stat(attachment.name).size === attachment.size) {
            result.skipped++;
            continue;
        }

        const target = fs.createWriteStream(attachment.name);

        try {
            await attachment.download(target);
            result.downloaded++;
        }
        catch(err) {
            if(!target.closed) {
                await new Promise<void>((resolve) => {
                    target.once("close", () => resolve());
                    target.destroy();
                });
            }

            fs.rm(attachment.name, {
                force: true
            });
            result.failed.push(`${attachment.name}: ${(err as Error).message}`);
        }
    }

    return result;
};
