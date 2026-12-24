// The testable parts of scripts/sync-media.mjs.
import { execFileSync } from "node:child_process";
import path from "node:path";

// Single source for what media we serve: the Keystatic upload rules, the R2
// content types, and the dev middleware all read this (see media-types.json).
import mediaTypes from "./media-types.json" with { type: "json" };

const contentTypes = { ...mediaTypes.video, ...mediaTypes.audio, ...mediaTypes.other };

export function contentTypeFor(file) {
  return contentTypes[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

// R2 object key: the file's path under assets/, always with forward slashes.
export function mediaKey(assetsRoot, file) {
  return path.relative(assetsRoot, file).split(path.sep).join("/");
}

// Staged repo-relative paths (from `git diff --cached --name-only`) that live
// under one of the watched assets/ subdirectories, as absolute paths.
export function stagedMediaFiles(staged, watchedDirs, repoRoot) {
  return staged
    .filter((relPath) => watchedDirs.some((dir) => relPath.startsWith(`assets/${dir}/`)))
    .map((relPath) => path.join(repoRoot, relPath));
}

// wrangler's R2 API calls intermittently hit transient "fetch failed" network
// errors on large batches — retry a few times before giving up.
export function withRetries(fn, maxAttempts, onRetry) {
  for (let attempt = 1; ; attempt++) {
    try {
      return fn();
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      onRetry(attempt + 1);
    }
  }
}

// Manifest keys (what's been uploaded to R2) whose local file no longer
// exists — moved or deleted — so their R2 objects are now orphans.
export function removedKeys(manifestKeys, assetsRoot, exists) {
  return manifestKeys.filter((key) => !exists(path.join(assetsRoot, ...key.split("/"))));
}

// With `shell: true` (Windows only, see sync-media.mjs) Node joins args into
// one command line unquoted, so a filename with spaces — Keystatic keeps
// original upload names — would be split into several arguments.
export function shellArg(arg, platform = process.platform) {
  return platform === "win32" && /[\s&|<>^()]/.test(arg) ? `"${arg}"` : arg;
}

// Repo paths printed by a git command. -z, because git otherwise quotes and
// escapes non-ASCII names, which then match nothing.
export function gitPaths(repoRoot, command, ...args) {
  return execFileSync("git", [command, "-z", ...args], { cwd: repoRoot, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
}

export function r2Args(action, bucket, key, extraArgs = []) {
  return ["--yes", "wrangler", "r2", "object", action, `${bucket}/${key}`, ...extraArgs, "--remote"];
}

// Uploads `files` whose hash differs from the manifest, then (if allowDelete)
// deletes objects whose file is gone. All uploads finish before any delete, so
// a failed upload never leaves a moved file missing from R2. `runR2` must throw
// on failure.
export async function syncMedia({ files, manifest, assetsRoot, allowDelete, exists, hashFile, runR2, saveManifest, log }) {
  const keys = Object.keys(manifest);
  const removed = allowDelete ? removedKeys(keys, assetsRoot, exists) : [];
  if (removed.length > 0 && removed.length === keys.length) {
    throw new Error(`refusing to delete all ${keys.length} R2 objects: is ${assetsRoot} missing?`);
  }

  let uploaded = 0;
  let unchanged = 0;
  for (const file of files) {
    const key = mediaKey(assetsRoot, file);
    const hash = await hashFile(file);
    if (manifest[key] === hash) {
      unchanged++;
      continue;
    }
    log(`Uploading ${key} to R2...`);
    runR2("put", key, [`--file=${file}`, `--content-type=${contentTypeFor(file)}`]);
    manifest[key] = hash;
    uploaded++;
    // Saved per file, so a later failure doesn't force re-uploading these.
    saveManifest(manifest);
  }

  for (const key of removed) {
    log(`Deleting ${key} from R2 (no longer in assets/)...`);
    runR2("delete", key);
    delete manifest[key];
    saveManifest(manifest);
  }

  return { uploaded, unchanged, deleted: removed.length };
}
