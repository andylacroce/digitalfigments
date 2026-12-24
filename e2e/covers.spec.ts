import { test, expect } from "@playwright/test";

// The player is framed from another site, so production's CSP can block it
// while the markup looks fine.
test("covers page loads the embedded YouTube player", async ({ page }) => {
  await page.route("https://www.youtube-nocookie.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>player stub</p>" })
  );
  await page.goto("/covers/");
  const player = page.locator("iframe.track-embed").first();
  await player.scrollIntoViewIfNeeded();
  await expect(player.contentFrame().getByText("player stub")).toBeVisible();
});
