import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Keystatic looks for a track's audio only in assets/media/<track-slug>/.
// Anywhere else and the CMS shows no file and can't delete the track.
const tracksDir = path.resolve(import.meta.dirname, "../content/tracks");

describe("track audio layout", () => {
  it.each(readdirSync(tracksDir))("%s", (file) => {
    const { media } = JSON.parse(readFileSync(path.join(tracksDir, file), "utf8"));
    if (media?.discriminant !== "audio") return;
    expect(media.value.startsWith(`/media/${path.basename(file, ".json")}/`)).toBe(true);
    expect(existsSync(path.resolve(tracksDir, "../../../assets", `.${media.value}`))).toBe(true);
  });
});
