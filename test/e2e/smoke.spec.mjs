import { test, expect } from "@playwright/test";

test("serves the archive and loads its first image without runtime errors", async ({ page, baseURL }) => {
  const failures = [];
  const origin = new URL(baseURL).origin;

  page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  page.on("response", (response) => {
    if (new URL(response.url()).origin === origin && response.status() >= 400) {
      failures.push(`HTTP ${response.status()}: ${response.url()}`);
    }
  });

  const manifestResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/data/thumbs.js"
  );

  await page.goto("/#archive-01");

  const loadedManifest = await manifestResponse;
  const manifestVersion = await page.locator('meta[name="media-manifest-version"]').getAttribute("content");
  expect(loadedManifest.ok()).toBe(true);
  expect(new URL(loadedManifest.url()).searchParams.get("v")).toBe(manifestVersion);
  expect(await loadedManifest.text()).toContain(
    `export const MEDIA_MANIFEST_VERSION = "${manifestVersion}";`
  );

  await expect(page).toHaveTitle(/ustzyix/);
  await expect(page.locator(".card").first()).toBeVisible();

  const firstImage = page.locator(".card").first().locator("img");
  await expect.poll(
    () => firstImage.evaluate((image) => image.complete && image.naturalWidth > 0),
    { timeout: 20_000 }
  ).toBe(true);

  const imageUrl = await firstImage.getAttribute("src");
  expect(new URL(imageUrl, baseURL).searchParams.get("v")).toMatch(/^[a-f0-9]{40}$/i);

  await expect(page.locator("#count")).toContainText(/\d+ items/);
  await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
  expect(failures).toEqual([]);
});

test("prefetches the Motion data module during initial startup", async ({ page }) => {
  const motionModuleResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === "/data/videos-01.js";
  });

  await page.goto("/#archive-01");
  await expect(page.locator(".card").first()).toBeVisible();

  const response = await motionModuleResponse;
  expect(response.ok()).toBe(true);
});

test("opens the Lightbox and restores focus after Escape", async ({ page }) => {
  await page.goto("/#archive-01");

  const firstCard = page.locator(".card").first();
  await expect(firstCard).toBeVisible();
  await firstCard.click({ force: true });

  await expect(page.locator("#lb")).toHaveClass(/open/);
  await expect(page.locator("#lbX")).toBeFocused();

  await page.keyboard.press("Escape");

  await expect(page.locator("#lb")).not.toHaveClass(/open/);
  await expect(firstCard).toBeFocused();
});

test("filters projects and switches to the Motion archive", async ({ page }) => {
  await page.goto("/#archive-01");

  await page.locator("#projBtn").click();
  await expect(page.locator("#pm")).toHaveClass(/open/);

  await page.getByRole("searchbox", { name: "Search projects" }).fill("Motion");
  const motionProject = page.locator("#pmList").getByRole("button", { name: /Motion/ });
  await expect(motionProject).toBeVisible();
  await motionProject.click();

  await expect(page).toHaveURL(/#videos-01$/);

  // The previous gallery remains in the DOM as a hidden cached view.
  // Scope the assertion to the newly active view instead of .card globally.
  const activeCards = page.locator(".proj-view:not([hidden]) .card");
  await expect(activeCards.first()).toBeVisible();
  await expect(activeCards.first()).toHaveAttribute("aria-label", /Velvet/);
  await expect(page.locator("#pm")).not.toHaveClass(/open/);
});

test("toggles between Scatter and Grid layouts", async ({ page }) => {
  await page.goto("/#archive-01");

  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-layout", "scatter");

  await page.locator("#layoutBtn").click();
  await expect(body).toHaveAttribute("data-layout", "grid");

  await page.locator("#layoutBtn").click();
  await expect(body).toHaveAttribute("data-layout", "scatter");
});
