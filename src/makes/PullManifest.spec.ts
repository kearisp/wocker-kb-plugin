import {describe, it, expect, beforeEach, afterEach} from "@jest/globals";
import {FileSystem} from "@wocker/core";
import FS from "fs";
import OS from "os";
import Path from "path";
import {PullManifest} from "./PullManifest";


describe("PullManifest", () => {
    let dir: string;
    let fs: FileSystem;

    beforeEach(() => {
        dir = FS.mkdtempSync(Path.join(OS.tmpdir(), "kb-manifest-"));
        fs = new FileSystem(Path.join(dir, "work"));
    });

    afterEach(() => {
        FS.rmSync(dir, {recursive: true, force: true});
    });

    it("is empty and writes nothing until something changes", () => {
        const manifest = PullManifest.make(fs);

        manifest.save();

        expect(manifest.list()).toEqual([]);
        expect(FS.existsSync(Path.join(dir, "work"))).toBe(false);
    });

    it("persists entries and creates the directory", () => {
        const manifest = PullManifest.make(fs);

        manifest.add({id: "PROJ-1", name: "PROJ-1"});
        manifest.add({id: "10", name: "10-roadmap"});
        manifest.save();

        expect(PullManifest.make(fs).list()).toEqual([
            {id: "PROJ-1", name: "PROJ-1"},
            {id: "10", name: "10-roadmap"}
        ]);
    });

    it("does not duplicate an entry, but keeps the same id under another name", () => {
        const manifest = PullManifest.make(fs);

        manifest.add({id: "10", name: "10-roadmap"});
        manifest.add({id: "10", name: "10-roadmap"});
        manifest.add({id: "10", name: "10-plan"});

        expect(manifest.list()).toEqual([
            {id: "10", name: "10-roadmap"},
            {id: "10", name: "10-plan"}
        ]);
    });

    it("removes only the given entry", () => {
        const manifest = PullManifest.make(fs);

        manifest.add({id: "10", name: "10-roadmap"});
        manifest.add({id: "10", name: "10-plan"});
        manifest.remove({id: "10", name: "10-roadmap"});
        manifest.save();

        expect(PullManifest.make(fs).list()).toEqual([{id: "10", name: "10-plan"}]);
    });

    it("drops entries that are not plain names", () => {
        fs.mkdir("", {recursive: true});
        fs.writeFile(".pull.json", JSON.stringify({
            documents: [
                {id: "A", name: "A"},
                {id: "B", name: "../outside"},
                {id: "C", name: "a/b"},
                {id: "D", name: ".."},
                {id: "E", name: ".pull.json"},
                {id: 5, name: "five"},
                {name: "no-id"},
                null
            ]
        }));

        expect(PullManifest.make(fs).list()).toEqual([{id: "A", name: "A"}]);
    });

    it("treats a broken file as empty", () => {
        fs.mkdir("", {recursive: true});

        for(const content of ["", "not json", "[]", "5", "null", "{\"documents\": {}}"]) {
            fs.writeFile(".pull.json", content);

            expect(PullManifest.make(fs).list()).toEqual([]);
        }
    });
});
