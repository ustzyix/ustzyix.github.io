import { test, expect } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

test.use({ trace: "off" });

test("Phase 3E scenario 8: missing Gallery Preview never requests the Original", async ({ page }, testInfo) => {
  test.setTimeout(90_000);

  const mediaOrigin = "https://pub-136d21b0407849eb8991fe8b9088aebe.r2.dev";
  const previewPath = "/videos/preview/008.END_1.preview.mp4";
  const originalPath = "/videos/008.END_1.mp4";
  const network = { previewRequests: [], originalRequests: [], otherMediaRequests: [] };

  await page.context().tracing.start({ screenshots: true, snapshots: true, sources: true });

  page.on("request", request => {
    const url = new URL(request.url());
    if (url.origin !== mediaOrigin) return;
    if (url.pathname === previewPath) network.previewRequests.push({ url: request.url(), method: request.method() });
    else if (url.pathname === originalPath) network.originalRequests.push({ url: request.url(), method: request.method() });
    else network.otherMediaRequests.push({ url: request.url(), method: request.method() });
  });

  page.on("response", response => {
    const url = new URL(response.url());
    if (url.origin === mediaOrigin && url.pathname === previewPath) {
      network.previewResponses.push({ url: response.url(), status: response.status() });
    }
  });
  network.previewResponses = [];

  // Intercept every request to the public media origin: no live R2 object is fetched.
  await page.route(mediaOrigin + "/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === previewPath) {
      await route.fulfill({
        status: 404,
        contentType: "video/mp4",
        body: "Scenario 8 synthetic missing Preview"
      });
      return;
    }
    if (url.pathname === originalPath) {
      await route.fulfill({ status: 418, body: "Original request is forbidden in this test" });
      return;
    }
    await route.fulfill({ status: 404, body: "External media blocked by Scenario 8 test" });
  });

  try {
    const missingPreviewResponse = page.waitForResponse(response =>
      new URL(response.url()).origin === mediaOrigin &&
      new URL(response.url()).pathname === previewPath &&
      response.status() === 404
    );

    await page.goto("/#videos-01");
    const firstCard = page.locator(".proj-view:not([hidden]) .card").first();
    await expect(firstCard).toBeVisible();
    await expect(firstCard).toHaveAttribute("aria-label", /Velvet/);

    const response = await missingPreviewResponse;
    expect(response.status()).toBe(404);

    const video = firstCard.locator("video");
    await expect.poll(() => firstCard.getAttribute("data-video-error"), { timeout: 20_000 }).toBe("preview");
    await expect.poll(() => video.evaluate(element => element.dataset.failed), { timeout: 20_000 }).toBe("true");

    // Runtime's CORS retry may request the same Preview URL again, but never Original.
    await expect.poll(() => network.previewRequests.length, { timeout: 10_000 }).toBeGreaterThanOrEqual(1);
    expect(network.previewRequests.every(item => new URL(item.url).pathname === previewPath)).toBe(true);
    expect(network.originalRequests).toEqual([]);
    expect(await video.getAttribute("data-src")).toContain(previewPath);

    await page.screenshot({ path: testInfo.outputPath("scenario-8-preview-error.png"), fullPage: true });
  } finally {
    await page.context().tracing.stop({ path: testInfo.outputPath("scenario-8-trace.zip") });
    const output = testInfo.outputPath("scenario-8-network.json");
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(network, null, 2) + "\n");
  }
});
