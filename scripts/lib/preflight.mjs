import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

function browsersCacheDir(env, platform, home) {
  if (env.PLAYWRIGHT_BROWSERS_PATH) return env.PLAYWRIGHT_BROWSERS_PATH;
  if (platform === "win32") return path.join(env.LOCALAPPDATA, "ms-playwright");
  if (platform === "darwin") return path.join(home, "Library", "Caches", "ms-playwright");
  return path.join(home, ".cache", "ms-playwright");
}

function chromiumRevision(root) {
  try {
    const pkg = createRequire(path.join(root, "noop.js")).resolve("playwright-core/package.json");
    const { browsers } = JSON.parse(readFileSync(path.join(path.dirname(pkg), "browsers.json"), "utf8"));
    return browsers.find((b) => b.name === "chromium").revision;
  } catch {
    return null;
  }
}

/** Returns a list of one-line fix messages for stale tooling (empty when fine). */
export function preflight({ root = process.cwd(), env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  const problems = [];
  const lock = path.join(root, "package-lock.json");
  const installed = path.join(root, "node_modules", ".package-lock.json");
  if (!existsSync(installed) || (existsSync(lock) && statSync(lock).mtimeMs > statSync(installed).mtimeMs)) {
    problems.push("node_modules is out of date: run `npm ci`");
  } else {
    const revision = chromiumRevision(root);
    if (revision && !existsSync(path.join(browsersCacheDir(env, platform, home), `chromium-${revision}`))) {
      problems.push("Playwright Chromium missing: run `npx playwright install chromium`");
    }
  }
  return problems;
}
