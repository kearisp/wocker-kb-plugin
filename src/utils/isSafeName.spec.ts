import {describe, it, expect} from "@jest/globals";
import {isSafeName} from "./isSafeName";
import {validateName} from "./validateName";


describe("isSafeName", () => {
    it("accepts plain names, including non-latin ones", () => {
        expect(isSafeName("PROJ-1")).toBe(true);
        expect(isSafeName("123-product-roadmap")).toBe(true);
        expect(isSafeName("123-план-релізу")).toBe(true);
        expect(isSafeName("report.final.png")).toBe(true);
    });

    it("rejects path separators, dots and hidden names", () => {
        expect(isSafeName("../x")).toBe(false);
        expect(isSafeName("a/b")).toBe(false);
        expect(isSafeName("a\\b")).toBe(false);
        expect(isSafeName(".")).toBe(false);
        expect(isSafeName("..")).toBe(false);
        expect(isSafeName(".pull.json")).toBe(false);
    });

    it("rejects empty, control-character and oversized names and non-strings", () => {
        expect(isSafeName("")).toBe(false);
        expect(isSafeName("a\u0000b")).toBe(false);
        expect(isSafeName("a\nb")).toBe(false);
        expect(isSafeName("a".repeat(201))).toBe(false);
        expect(isSafeName(undefined)).toBe(false);
        expect(isSafeName(5)).toBe(false);
    });
});

describe("validateName", () => {
    it("accepts account names", () => {
        expect(validateName("work")).toBe(true);
        expect(validateName("my.work_1-a")).toBe(true);
        expect(validateName(".work")).toBe(true);
    });

    it("rejects names made of dots only", () => {
        expect(validateName(".")).not.toBe(true);
        expect(validateName("..")).not.toBe(true);
        expect(validateName("...")).not.toBe(true);
    });

    it("rejects empty names and forbidden characters", () => {
        expect(validateName("")).not.toBe(true);
        expect(validateName(undefined)).not.toBe(true);
        expect(validateName("a b")).not.toBe(true);
        expect(validateName("a/b")).not.toBe(true);
    });
});
