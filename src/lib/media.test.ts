import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mediaUrl, youtubeEmbedUrl } from "./media";

describe("mediaUrl", () => {
  beforeEach(() => {
    vi.stubEnv("PUBLIC_MEDIA_BASE_URL", "https://media.test");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves a /media/ path against the CDN base URL outside dev", () => {
    vi.stubEnv("DEV", false);
    expect(mediaUrl("/media/2016/07/song.mp3")).toBe("https://media.test/media/2016/07/song.mp3");
  });

  it("uses the bare path in dev, so the dev-server middleware serves it from disk", () => {
    vi.stubEnv("DEV", true);
    expect(mediaUrl("/media/2016/07/song.mp3")).toBe("/media/2016/07/song.mp3");
  });

  it("leaves other paths (e.g. external embed URLs) untouched", () => {
    vi.stubEnv("DEV", false);
    const url = "https://www.youtube.com/watch?v=zJF4OTOZa6E";
    expect(mediaUrl(url)).toBe(url);
  });
});

describe("youtubeEmbedUrl", () => {
  it.each([
    "https://www.youtube.com/watch?v=zJF4OTOZa6E",
    "https://www.youtube.com/watch?list=x&v=zJF4OTOZa6E&t=3",
    "https://youtu.be/zJF4OTOZa6E?si=abc",
    "https://youtube.com/shorts/zJF4OTOZa6E",
    "https://m.youtube.com/embed/zJF4OTOZa6E",
  ])("turns %s into a player URL", (url) => {
    expect(youtubeEmbedUrl(url)).toBe("https://www.youtube-nocookie.com/embed/zJF4OTOZa6E");
  });

  it("returns null for other links", () => {
    expect(youtubeEmbedUrl("https://example.com/watch?v=zJF4OTOZa6E")).toBeNull();
    expect(youtubeEmbedUrl("/media/a/b.mp4")).toBeNull();
    expect(youtubeEmbedUrl("https://youtu.be/zJF4OTOZa6Ex")).toBeNull();
  });
});
