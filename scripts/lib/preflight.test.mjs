import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { preflight } from "./preflight.mjs";

const dirs = [];
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "preflight-"));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function project({ wanted = "1.0.0", extra = {}, revision = "42" } = {}) {
  const root = tmp();
  const core = path.join(root, "node_modules", "playwright-core");
  mkdirSync(core, { recursive: true });
  writeFileSync(path.join(core, "package.json"), '{"name":"playwright-core","version":"1.0.0"}');
  writeFileSync(path.join(core, "browsers.json"), JSON.stringify({ browsers: [{ name: "chromium", revision }] }));
  const lock = (version, more) => JSON.stringify({ packages: { "": {}, "node_modules/a": { version }, ...more } });
  writeFileSync(path.join(root, "package-lock.json"), lock(wanted, extra));
  // npm leaves the root ("") entry out of the installed copy.
  writeFileSync(path.join(root, "node_modules", ".package-lock.json"), JSON.stringify({ packages: { "node_modules/a": { version: "1.0.0" } } }));
  return root;
}

describe("preflight", () => {
  it("passes when installed and Chromium is cached", () => {
    const cache = tmp();
    mkdirSync(path.join(cache, "chromium-42"));
    expect(preflight({ root: project(), env: { PLAYWRIGHT_BROWSERS_PATH: cache } })).toBeNull();
  });

  it("flags node_modules that differs from the lockfile or is missing", () => {
    const fix = { problem: "node_modules is out of date", command: "npm ci" };
    expect(preflight({ root: project({ wanted: "2.0.0" }), env: {} })).toEqual(fix);
    expect(preflight({ root: project({ extra: { "node_modules/b": { version: "1.0.0" } } }), env: {} })).toEqual(fix);
    expect(preflight({ root: tmp(), env: {} })).toEqual(fix);
  });

  it("ignores optional packages that were not installed", () => {
    const root = project({ extra: { "node_modules/b": { version: "1.0.0", optional: true } } });
    rmSync(path.join(root, "node_modules", "playwright-core"), { recursive: true });
    expect(preflight({ root, env: {} })).toBeNull();
  });

  it("finds the cache per platform", () => {
    const home = tmp();
    const root = project();
    const at = (...parts) => mkdirSync(path.join(...parts, "chromium-42"), { recursive: true });
    at(home, ".cache", "ms-playwright");
    at(home, "Library", "Caches", "ms-playwright");
    at(home, "local", "ms-playwright");
    expect(preflight({ root, env: {}, platform: "linux", home })).toBeNull();
    expect(preflight({ root, env: {}, platform: "darwin", home })).toBeNull();
    expect(preflight({ root, env: { LOCALAPPDATA: path.join(home, "local") }, platform: "win32", home })).toBeNull();
    expect(preflight({ root, env: {}, platform: "linux", home: tmp() })).not.toBeNull();
  });

  it("skips the browser check when playwright is not installed", () => {
    const root = project();
    rmSync(path.join(root, "node_modules", "playwright-core"), { recursive: true });
    expect(preflight({ root, env: {} })).toBeNull();
  });

  it("flags a missing Chromium revision", () => {
    expect(preflight({ root: project(), env: { PLAYWRIGHT_BROWSERS_PATH: tmp() } })).toEqual({
      problem: "Playwright Chromium missing",
      command: "npx playwright install chromium",
    });
  });
});
