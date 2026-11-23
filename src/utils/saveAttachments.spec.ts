import {describe, it, expect, beforeEach, afterEach} from "@jest/globals";
import {FileSystem} from "@wocker/core";
import FS from "fs";
import OS from "os";
import Path from "path";
import {Writable} from "stream";
import {saveAttachments} from "./saveAttachments";
import {KbProviderContract} from "../types/KbProviderContract";


const attachment = (name: string, size: number): KbProviderContract.Attachment => ({
    name,
    size,
    download: (target: Writable) => {
        return new Promise<void>((resolve) => target.end("x".repeat(size), resolve));
    }
});

describe("saveAttachments", () => {
    let root: string;
    let dir: string;
    let fs: FileSystem;

    beforeEach(() => {
        root = FS.mkdtempSync(Path.join(OS.tmpdir(), "kb-attachments-"));
        dir = Path.join(root, "attachments");
        fs = new FileSystem(dir);
    });

    afterEach(() => {
        FS.rmSync(root, {recursive: true, force: true});
    });

    it("does not create the directory when there is nothing to save", async () => {
        const result = await saveAttachments(fs, []);

        expect(result).toEqual({downloaded: 0, skipped: 0, failed: []});
        expect(FS.existsSync(dir)).toBe(false);
    });

    it("downloads missing files and skips same-size ones", async () => {
        await saveAttachments(fs, [attachment("a.txt", 3)]);

        const result = await saveAttachments(fs, [attachment("a.txt", 3), attachment("b.txt", 2)]);

        expect(result.downloaded).toBe(1);
        expect(result.skipped).toBe(1);
    });

    it("re-downloads a file whose size changed", async () => {
        await saveAttachments(fs, [attachment("a.txt", 3)]);

        const result = await saveAttachments(fs, [attachment("a.txt", 5)]);

        expect(result.downloaded).toBe(1);
        expect(FS.statSync(Path.join(dir, "a.txt")).size).toBe(5);
    });

    it("reports failures and leaves no partial file", async () => {
        const result = await saveAttachments(fs, [{
            name: "a.txt",
            size: 3,
            download: async () => {
                throw new Error("boom");
            }
        }, attachment("b.txt", 1)]);

        expect(result.failed).toEqual(["a.txt: boom"]);
        expect(result.downloaded).toBe(1);
        expect(FS.existsSync(Path.join(dir, "a.txt"))).toBe(false);
    });

    it("refuses names that would leave the directory", async () => {
        const result = await saveAttachments(fs, [attachment("../escape.txt", 1), attachment(".hidden", 1)]);

        expect(result.downloaded).toBe(0);
        expect(result.failed).toHaveLength(2);
        expect(FS.existsSync(Path.join(root, "escape.txt"))).toBe(false);
        expect(FS.readdirSync(dir)).toEqual([]);
    });
});
