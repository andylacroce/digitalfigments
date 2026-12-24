import { expect, it } from "vitest";
import { audioFile, videoFile } from "./keystatic.config";

const file = (extension: string) => ({ data: new Uint8Array(), extension, filename: `a.${extension}` });
const errorFrom = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected a validation error");
};

it("accepts playable types in any case", () => {
  expect(() => videoFile.validate(file("mp4"))).not.toThrow();
  expect(() => videoFile.validate(file("MP4"))).not.toThrow();
  expect(() => audioFile.validate(file("mp3"))).not.toThrow();
});

it("rejects the wrong type with an error Keystatic will show", () => {
  expect(() => audioFile.validate(file("mp4"))).toThrow(".mp4");
  const wrongType = errorFrom(() => videoFile.validate(file("mp3")));
  expect(wrongType.message).toContain(".mp3");
  // Same class as Keystatic's own "required" error; a plain Error is swallowed.
  expect(wrongType.constructor).toBe(errorFrom(() => videoFile.validate(null)).constructor);
});
