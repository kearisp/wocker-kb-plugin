import {ATTACHMENTS_DIR} from "../env";
import {KbAttachment} from "../types/KbAttachment";
import {encodeLinkPath} from "./encodeLinkPath";


export const rewriteAttachmentUrls = (text: string, attachments: KbAttachment[]): string => {
    if(attachments.length === 0) {
        return text;
    }

    return text.replace(/https?:\/\/[^\s)>\]]+/g, (url) => {
        const attachment = attachments.find((item) => url.includes(item.id));

        return attachment
            ? encodeLinkPath(`${ATTACHMENTS_DIR}/${attachment.localName}`)
            : url;
    });
};
