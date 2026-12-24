// Mirrors assets/media/ to the R2 bucket that serves it in production (see
// src/lib/media.ts and README.md). These files stay committed to git as
// the source of truth, but must never land under public/ — Vercel bundles
// a full copy of public/ into every deployment it retains, which
// exhausts the free storage quota.
//
// Default mode only looks at what's staged for commit (fast no-op on a
// normal code-only commit); --all rescans everything, for a manual full
// resync. Only --all deletes R2 objects whose file was moved or removed from
// assets/media/ (the manifest records what R2 holds). The pre-commit hook never
// does: a file missing from this checkout may still be live. The sync-media
// workflow runs --all once a change reaches main.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { gitPaths, r2Args, shellArg, stagedMediaFiles, syncMedia, withRetries } from "./lib/media.mjs";

const repoRoot = path.resolve(import.meta.dirname, "..");
const assetsRoot = path.join(repoRoot, "assets");
const manifestPath = path.join(assetsRoot, ".media-manifest.json");
const watchedDirs = ["media"];
const bucket = process.env.R2_MEDIA_BUCKET ?? "digitalfigments-media";
const isFullScan = process.argv.includes("--all");
// Windows' npx is a .cmd shim — execFileSync can't resolve it without a
// shell, but `shell: true` passes args unescaped (Node flags this as
// DEP0190). Naming the shim explicitly avoids needing a shell at all.
const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";

function loadManifest() {
  if (!existsSync(manifestPath)) return {};
  return JSON.parse(readFileSync(manifestPath, "utf8"));
}

function sha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full)));
    else files.push(full);
  }
  return files;
}

async function candidateFiles() {
  if (isFullScan) {
    const files = [];
    for (const dir of watchedDirs) {
      const abs = path.join(assetsRoot, dir);
      if (existsSync(abs)) files.push(...(await walk(abs)));
    }
    return files;
  }

  const staged = gitPaths(repoRoot, "diff", "--cached", "--name-only", "--diff-filter=ACMR");

  return stagedMediaFiles(staged, watchedDirs, repoRoot);
}

// shell: true works around a Node/Windows spawnSync EINVAL on long-running
// npx.cmd children (surfaced on Node 26). That leaves args unquoted, and
// filenames come from uploads, so each one goes through shellArg.
function r2Object(action, key, extraArgs = []) {
  const maxAttempts = 3;
  withRetries(
    () =>
      execFileSync(
        npxCommand,
        r2Args(action, bucket, key, extraArgs).map((a) => shellArg(a)),
        { cwd: repoRoot, stdio: "inherit", shell: process.platform === "win32" }
      ),
    maxAttempts,
    (next) => console.warn(`Retrying ${key} (attempt ${next}/${maxAttempts})...`)
  );
}

function saveManifest(manifest) {
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}
`);
}

async function main() {
  const { uploaded, unchanged, deleted } = await syncMedia({
    files: await candidateFiles(),
    manifest: loadManifest(),
    assetsRoot,
    allowDelete: isFullScan,
    exists: existsSync,
    hashFile: sha256,
    runR2: r2Object,
    saveManifest,
    log: console.log,
  });
  if (uploaded + unchanged + deleted === 0) return;

  if (uploaded > 0 && !isFullScan) {
    execFileSync("git", ["add", manifestPath], { cwd: repoRoot });
  }

  console.log(`sync-media: ${uploaded} uploaded, ${unchanged} unchanged, ${deleted} deleted.`);
}

main().catch((err) => {
  console.error("sync-media failed:", err.message ?? err);
  process.exit(1);
});
