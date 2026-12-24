// Starts both servers inside the Playwright process instead of via
// `webServer`: on Windows, Playwright stops those with `taskkill`, which can
// take several seconds per server.
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { dev } from "astro";
import handler from "serve-handler";
import { KEYSTATIC_PORT, PORT } from "./ports";

const root = path.resolve(import.meta.dirname, "..");
const adminUrl = `http://localhost:${KEYSTATIC_PORT}/keystatic`;
const respondsOk = (timeout: number) =>
  fetch(adminUrl, { signal: AbortSignal.timeout(timeout) }).then(
    (res) => res.ok,
    () => false
  );

export default async function globalSetup() {
  const stops: (() => unknown)[] = [];
  const teardown = async () => {
    for (const stop of stops) await stop();
  };

  try {
    // The whole site prerenders to static HTML (see astro.config.mjs), so
    // `dist/client` is served directly rather than through `astro preview`.
    // Never reuses a running server: the tests must see this build.
    const dist = path.join(root, "dist", "client");
    if (!existsSync(path.join(dist, "index.html"))) throw new Error("dist/client is missing: run `npm run build` first");
    // Send production's site-wide headers, so the tests run under the same CSP.
    const { headers } = JSON.parse(readFileSync(path.join(root, "vercel.json"), "utf8")).headers[0];
    const site = createServer((req, res) => {
      for (const { key, value } of headers) res.setHeader(key, value);
      return handler(req, res, { public: dist });
    });
    await new Promise<void>((resolve, reject) => site.once("error", reject).listen(PORT, resolve));
    stops.push(() => {
      site.closeAllConnections();
      site.close();
    });

    // The Keystatic admin is server-rendered, so it only exists under the dev
    // server (local storage mode, no login). Used by e2e/keystatic.spec.ts.
    if (process.env.CI || !(await respondsOk(2_000))) {
      const admin = await dev({ root, server: { port: KEYSTATIC_PORT, host: "localhost" }, logLevel: "error" });
      stops.push(() => admin.stop());
      if (admin.address.port !== KEYSTATIC_PORT) throw new Error(`port ${KEYSTATIC_PORT} is in use`);
      // Compile the admin once here so the first test doesn't pay for it.
      if (!(await respondsOk(120_000))) throw new Error(`${adminUrl} did not load`);
    }
  } catch (error) {
    await teardown();
    throw error;
  }

  return teardown;
}
