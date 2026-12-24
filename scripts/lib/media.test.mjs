import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  contentTypeFor,
  gitPaths,
  mediaKey,
  r2Args,
  removedKeys,
  shellArg,
  stagedMediaFiles,
  syncMedia,
  withRetries,
} from "./media.mjs";

describe("contentTypeFor", () => {
  it("maps known extensions case-insensitively", () => {
    expect(contentTypeFor("a/song.mp3")).toBe("audio/mpeg");
    expect(contentTypeFor("a/clip.MP4")).toBe("video/mp4");
    expect(contentTypeFor("a/phone.mov")).toBe("video/quicktime");
    expect(contentTypeFor("a/voice.ogg")).toBe("audio/ogg");
    expect(contentTypeFor("a/a2z-covers.zip")).toBe("application/zip");
  });

  it("falls back to octet-stream for unknown extensions", () => {
    expect(contentTypeFor("a/readme.txt")).toBe("application/octet-stream");
  });
});

describe("mediaKey", () => {
  it("is the path under assets/ with forward slashes", () => {
    const root = path.join("repo", "assets");
    expect(mediaKey(root, path.join(root, "media", "2016", "song.mp3"))).toBe("media/2016/song.mp3");
  });
});

describe("stagedMediaFiles", () => {
  it("keeps only files under watched dirs, as absolute paths", () => {
    const staged = ["assets/media/a.mp3", "assets/other/b.mp3", "src/index.ts"];
    expect(stagedMediaFiles(staged, ["media"], "repo")).toEqual([path.join("repo", "assets/media/a.mp3")]);
  });
});

describe("removedKeys", () => {
  it("returns manifest keys whose local file is gone", () => {
    const root = path.join("repo", "assets");
    const present = new Set([path.join(root, "media", "a.mp3"), path.join(root, "media", "post", "b.mp4")]);
    const keys = ["media/a.mp3", "media/old.mp4", "media/post/b.mp4", "media/post/moved.mp4"];
    expect(removedKeys(keys, root, (f) => present.has(f))).toEqual(["media/old.mp4", "media/post/moved.mp4"]);
  });
});

describe("shellArg", () => {
  it("quotes args with spaces or shell metacharacters on Windows only", () => {
    expect(shellArg("bucket/media/a b.png", "win32")).toBe('"bucket/media/a b.png"');
    expect(shellArg("--remote", "win32")).toBe("--remote");
    expect(shellArg("bucket/media/a b.png", "linux")).toBe("bucket/media/a b.png");
  });
});

it.each(["&", "|", "<", ">", "^", "(", ")"])("shellArg quotes %s even without a space", (c) => {
  expect(shellArg(`a${c}b`, "win32")).toBe(`"a${c}b"`);
});

describe("withRetries", () => {
  it("returns the result without retrying on success", () => {
    const onRetry = vi.fn();
    expect(withRetries(() => "ok", 3, onRetry)).toBe("ok");
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("retries transient failures, reporting the next attempt number", () => {
    const fn = vi.fn().mockImplementationOnce(() => {
      throw new Error("fetch failed");
    }).mockReturnValue("ok");
    const onRetry = vi.fn();
    expect(withRetries(fn, 3, onRetry)).toBe("ok");
    expect(onRetry).toHaveBeenCalledExactlyOnceWith(2);
  });

  it("rethrows once attempts are exhausted", () => {
    const fn = vi.fn(() => {
      throw new Error("fetch failed");
    });
    const onRetry = vi.fn();
    expect(() => withRetries(fn, 3, onRetry)).toThrow("fetch failed");
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
});

it("r2Args targets the remote bucket", () => {
  expect(r2Args("delete", "b", "media/a.mp3")).toEqual(
    ["--yes", "wrangler", "r2", "object", "delete", "b/media/a.mp3", "--remote"]
  );
});

it("gitPaths returns non-ASCII names as they are on disk", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "git-paths-"));
  // A git hook sets GIT_DIR and friends, which would point these at this repo.
  const saved = { ...process.env };
  for (const name of Object.keys(process.env)) if (name.startsWith("GIT_")) delete process.env[name];
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    mkdirSync(path.join(dir, "assets", "media"), { recursive: true });
    writeFileSync(path.join(dir, "assets", "media", "café.mp3"), "x");
    execFileSync("git", ["add", "."], { cwd: dir });
    expect(gitPaths(dir, "diff", "--cached", "--name-only")).toEqual(["assets/media/café.mp3"]);
  } finally {
    Object.assign(process.env, saved);
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("syncMedia", () => {
  const root = path.join("repo", "assets");
  const file = (name) => path.join(root, "media", name);

  // `disk` maps each existing file to its hash.
  function setup({ disk, manifest, files = Object.keys(disk), allowDelete = true, failOn }) {
    const calls = [];
    const saved = [];
    const run = () =>
      syncMedia({
        files: files.map(file),
        manifest,
        assetsRoot: root,
        allowDelete,
        exists: (f) => Object.keys(disk).some((name) => file(name) === f),
        hashFile: async (f) => disk[path.basename(f)],
        runR2: (action, key, extra) => {
          if (key === failOn) throw new Error("fetch failed");
          calls.push([action, key, ...(extra ?? [])]);
        },
        saveManifest: (m) => saved.push({ ...m }),
        log: () => {},
      });
    return { run, calls, saved };
  }

  it("uploads what changed, then deletes what is gone", async () => {
    const { run, calls, saved } = setup({
      disk: { "new.mp3": "n", "same.mp3": "s" },
      manifest: { "media/same.mp3": "s", "media/old.mp3": "o" },
    });
    expect(await run()).toEqual({ uploaded: 1, unchanged: 1, deleted: 1 });
    expect(calls).toEqual([
      ["put", "media/new.mp3", `--file=${file("new.mp3")}`, "--content-type=audio/mpeg"],
      ["delete", "media/old.mp3"],
    ]);
    expect(saved.at(-1)).toEqual({ "media/same.mp3": "s", "media/new.mp3": "n" });
  });

  it("deletes nothing when an upload fails, and keeps the uploads that worked", async () => {
    const { run, calls, saved } = setup({
      disk: { "a.mp3": "a", "b.mp3": "b", "kept.mp3": "k" },
      files: ["a.mp3", "b.mp3"],
      manifest: { "media/kept.mp3": "k", "media/old.mp3": "o" },
      failOn: "media/b.mp3",
    });
    await expect(run()).rejects.toThrow("fetch failed");
    expect(calls.map(([action]) => action)).toEqual(["put"]);
    expect(saved.at(-1)).toEqual({ "media/kept.mp3": "k", "media/old.mp3": "o", "media/a.mp3": "a" });
  });

  it("never deletes unless allowed (the pre-commit hook)", async () => {
    const manifest = { "media/kept.mp3": "k", "media/missing.mp3": "m" };
    const { run, calls } = setup({ disk: { "kept.mp3": "k" }, manifest, allowDelete: false });
    expect((await run()).deleted).toBe(0);
    expect(calls).toEqual([]);
    expect(manifest).toHaveProperty(["media/missing.mp3"]);
  });

  it("refuses to delete everything, before touching R2", async () => {
    const { run, calls } = setup({ disk: { "new.mp3": "n" }, manifest: { "media/a.mp3": "a", "media/b.mp3": "b" } });
    await expect(run()).rejects.toThrow(/refusing to delete all/);
    expect(calls).toEqual([]);
  });

  it("keeps a key whose delete failed", async () => {
    const manifest = { "media/kept.mp3": "k", "media/old.mp3": "o" };
    const { run, saved } = setup({ disk: { "kept.mp3": "k" }, manifest, failOn: "media/old.mp3" });
    await expect(run()).rejects.toThrow("fetch failed");
    expect(manifest).toHaveProperty(["media/old.mp3"]);
    expect(saved).toEqual([]);
  });
});
