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

test("plays the Motion preview and original video from Cloudflare R2", async ({ page }) => {
  test.setTimeout(90_000);

  await page.goto("/#videos-01");

  const activeCards = page.locator(".proj-view:not([hidden]) .card");
  const firstCard = activeCards.first();
  await expect(firstCard).toBeVisible();
  await expect(firstCard).toHaveAttribute("aria-label", /Velvet/);
  const preview = firstCard.locator("video");

  // The gallery preview must load from the public R2 origin and autoplay muted.
  await expect.poll(
    () => preview.evaluate((video) =>
      video.readyState >= 2 && !video.paused && video.currentTime > 0
    ),
    { timeout: 30_000 }
  ).toBe(true);

  const previewSource = await preview.evaluate((video) =>
    video.currentSrc || video.dataset.src
  );
  const previewUrl = new URL(previewSource);
  expect(previewUrl.hostname).toMatch(/\.r2\.dev$/);
  expect(previewUrl.pathname).toBe("/videos/preview/008.END_1.preview.mp4");

  // Opening the card must switch from the small preview to the R2 original.
  await firstCard.click({ force: true });

  const original = page.locator("#lbVid");
  await expect.poll(
    () => original.evaluate((video) =>
      video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0
    ),
    { timeout: 30_000 }
  ).toBe(true);

  const originalSource = await original.evaluate((video) =>
    video.currentSrc || video.src
  );
  const originalUrl = new URL(originalSource);
  expect(originalUrl.hostname).toMatch(/\.r2\.dev$/);
  expect(originalUrl.pathname).toBe("/videos/008.END_1.mp4");

  const playbackAdvanced = await original.evaluate(async (video) => {
    video.muted = true;
    await video.play();
    const start = video.currentTime;
    await new Promise((resolve) => setTimeout(resolve, 700));
    const advanced = video.currentTime > start + 0.05;
    video.pause();
    return advanced;
  });
  expect(playbackAdvanced).toBe(true);

  const seekSucceeded = await original.evaluate(async (video) => {
    const target = Math.min(video.duration * 0.5, video.duration - 0.25);
    if (!Number.isFinite(target) || target <= 0) return false;

    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Video seek timed out")), 10_000);
      video.addEventListener("seeked", () => {
        clearTimeout(timeout);
        resolve();
      }, { once: true });
      video.currentTime = target;
    });

    return Math.abs(video.currentTime - target) < 0.75;
  });
  expect(seekSucceeded).toBe(true);
});

for (const projectId of ["archive-01", "videos-01"]) {
  test(`renders crawler metadata for ${projectId} without executing JavaScript`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(new URL(`/p/${projectId}/`, baseURL).href);

    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
      "content", `https://ustzyix.github.io/p/${projectId}/`
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
      "content", /^https:\/\/ustzyix\.github\.io\//
    );
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
      "content", "summary_large_image"
    );
    await expect(page.getByRole("link", { name: /Open .* in ustzyix/ })).toBeVisible();
    await context.close();
  });

  test(`redirects human visitors from ${projectId} to the hash route`, async ({ page, baseURL }) => {
    await page.goto(new URL(`/p/${projectId}/`, baseURL).href);
    await expect(page).toHaveURL(new RegExp(`/#${projectId}$`));
    await expect(page.locator(".proj-view:not([hidden]) .card").first()).toBeVisible();
  });
}
