import { test, expect } from "@playwright/test";

test.describe("photo gallery", () => {
  test("packs images into more than one column and fades each in", async ({ page }) => {
    await page.goto("/posts/more-autumn-magic");
    const gallery = page.locator(".gallery").first();
    await expect(gallery).toBeVisible();

    const items = gallery.locator(".gallery-item");
    await items.last().scrollIntoViewIfNeeded();
    await expect(gallery.locator(".gallery-item:not(.is-visible)")).toHaveCount(0);
    const rows = await items.evaluateAll((els) => els.map((el) => (el as HTMLElement).style.gridRowEnd));
    for (const row of rows) expect(row).toMatch(/^span \d+$/);

    const lefts = await items.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().left));
    expect(new Set(lefts).size).toBeGreaterThan(1);
  });
});

test.describe("lightbox", () => {
  test("opens on image click and closes on background click", async ({ page }) => {
    await page.goto("/posts/basil");
    const lightbox = page.locator("#lightbox");
    await expect(lightbox).toBeHidden();

    await page.locator("main img").first().click();
    await expect(lightbox).toBeVisible();

    await lightbox.click({ position: { x: 5, y: 5 } });
    await expect(lightbox).toBeHidden();
  });

  test("steps through gallery images, showing an arrow only where there's somewhere to go", async ({ page }) => {
    await page.goto("/posts/more-autumn-magic");
    const images = page.locator(".gallery").first().locator("img");
    const total = await images.count();
    const shows = async (n: number) => {
      const src = await images.nth(n).evaluate((img: HTMLImageElement) => img.currentSrc || img.src);
      await expect(page.locator("#lightbox-img")).toHaveJSProperty("src", src);
    };
    const lightbox = page.locator("#lightbox");
    const count = lightbox.locator(".lightbox-count");
    const prev = lightbox.locator(".lightbox-prev");
    const next = lightbox.locator(".lightbox-next");

    await images.first().click();
    await shows(0);
    await expect(count).toHaveText(`1 / ${total}`);
    await expect(prev).toBeHidden();
    await expect(next).toBeVisible();

    await next.click();
    await expect(count).toHaveText(`2 / ${total}`);
    await shows(1);
    await expect(prev).toBeVisible();
    await expect(next).toBeVisible();

    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(count).toHaveText(`1 / ${total}`);

    for (let i = 1; i < total; i++) await page.keyboard.press("ArrowRight");
    await expect(count).toHaveText(`${total} / ${total}`);
    await shows(total - 1);
    await expect(next).toBeHidden();
    await expect(prev).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(lightbox).toBeHidden();
  });

  test("hides carousel controls for a lone image", async ({ page }) => {
    await page.goto("/posts/basil");
    await page.locator("main img").first().click();
    await expect(page.locator("#lightbox")).toBeVisible();
    for (const control of [".lightbox-prev", ".lightbox-next", ".lightbox-count"]) {
      await expect(page.locator(`#lightbox ${control}`)).toBeHidden();
    }
  });
});

test.describe("theme toggle", () => {
  test("defaults to light even when the OS prefers dark", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(250, 246, 238)");
  });

  test("switches theme and persists across reload", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const initial = (await html.getAttribute("data-theme")) ?? "light";
    const next = initial === "dark" ? "light" : "dark";

    await page.locator("#theme-toggle").click();
    await expect(html).toHaveAttribute("data-theme", next);

    await page.reload();
    await expect(html).toHaveAttribute("data-theme", next);

    await page.locator("#theme-toggle").click();
    await expect(html).toHaveAttribute("data-theme", initial);
  });
});

test.describe("back to top", () => {
  test("appears after scrolling and returns to the top on click", async ({ page }) => {
    await page.goto("/");
    const button = page.locator("#back-to-top");
    await expect(button).toBeHidden();

    await page.evaluate(() => window.scrollTo(0, 800));
    await expect(button).toBeVisible();

    await button.click();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(button).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.documentElement.style.scrollBehavior)).toBe("");
  });
});
