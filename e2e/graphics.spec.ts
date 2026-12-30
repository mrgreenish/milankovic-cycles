import { expect, test } from "@playwright/test";

const textureRequest =
  /\/_next\/static\/media\/(?:day-|detail-|night-|clouds-|flow-noise\.)/;
const noiseRequest = /\/flow-noise\.[\w-]+\.png$/;
const highResDayRequest = /\/day-4096\.[\w-]+\.(?:ktx2|webp)$/;
const sharperRequest = /\/(?:day|detail|night|clouds)-(?:2048|4096)\.[\w-]+\.(?:ktx2|webp)$/;
const compressedRequest = /\/_next\/static\/media\/[^/]+\.ktx2$/;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__ORBITAL_SCENE_TEST__ = { time: 12, quality: "medium" };
  });
});

test("all scene focuses render and share the unchanged orbital controls", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      /shader|WebGL|texture/i.test(message.text())
    )
      errors.push(message.text());
  });
  await page.goto("/lab");
  const viewport = page.locator(".scene-viewport");
  const canvas = viewport.locator("canvas");
  await expect(viewport).toHaveAttribute("data-ready", "true", {
    timeout: 20000,
  });
  await expect(canvas).toHaveAttribute("data-texture-tier", "day-1024");
  for (const [id, focus] of [
    ["lab-eccentricity", "shape"],
    ["lab-obliquity", "tilt"],
    ["lab-precession", "direction"],
  ]) {
    await page.locator(`#${id}`).focus();
    await expect(page.locator(".stage")).toHaveAttribute("data-focus", focus);
    await page.locator(`#${id}`).press("End");
    await expect(viewport).toHaveAttribute("data-ready", "true");
    if (focus === "shape") {
      await expect(page.locator(".space-label").filter({ hasText: /^Closest/ }).locator("small"))
        .toHaveText("0.942 AU");
      await expect(page.locator(".space-label").filter({ hasText: /^Farthest/ }).locator("small"))
        .toHaveText("1.058 AU");
    } else if (focus === "tilt") {
      await expect(page.locator(".space-label").filter({ hasText: /^24\.60°$/ }))
        .toHaveCount(1);
    }
    await page.locator(`#${id}`).press("Home");
    await expect(viewport).toHaveAttribute("data-ready", "true");
    if (focus === "shape") {
      await expect(page.locator(".space-label").filter({ hasText: /^Closest/ }).locator("small"))
        .toHaveText("1.000 AU");
      await expect(page.locator(".space-label").filter({ hasText: /^Farthest/ }).locator("small"))
        .toHaveText("1.000 AU");
    } else if (focus === "tilt") {
      await expect(page.locator(".space-label").filter({ hasText: /^22\.00°$/ }))
        .toHaveCount(1);
    }
  }
  await page.getByRole("button", { name: "True shape", exact: true }).click();
  await expect(page).toHaveURL(/scale=actual/);
  await page.getByRole("button", { name: "Reset all", exact: true }).click();
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "combined");
  await page.getByRole("button", { name: "Stretched ×5", exact: true }).click();
  await expect(page).toHaveURL(/\/lab$/);
  expect(errors).toEqual([]);
});

test("a small globe stays on the light maps", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sharper: string[] = [];
  page.on("request", (request) => {
    if (sharperRequest.test(request.url())) sharper.push(request.url());
  });
  await page.goto("/");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  await page.waitForTimeout(1500);
  await expect(page.locator(".scene-viewport canvas")).toHaveAttribute(
    "data-texture-tier",
    "day-1024",
  );
  expect(sharper).toEqual([]);
});

test("a large globe keeps its light maps when sharper ones cannot be fetched", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  let tries = 0;
  const plain: string[] = [];
  await page.route(compressedRequest, (route) => {
    tries++;
    return route.abort();
  });
  page.on("request", (request) => {
    if (sharperRequest.test(request.url()) && request.url().endsWith(".webp"))
      plain.push(request.url());
  });
  await page.goto("/");
  // Three tries for each of the four maps.
  await expect.poll(() => tries, { timeout: 25000 }).toBe(12);
  await expect(page.locator(".scene-viewport")).toHaveAttribute("data-ready", "true");
  await expect(page.locator(".scene-viewport canvas")).toHaveAttribute(
    "data-texture-tier",
    "day-1024",
  );
  // The larger plain files would only take longer on the same connection.
  expect(plain).toEqual([]);
});

test("a compressed map that cannot be read is replaced by the plain image", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route(compressedRequest, (route) =>
    route.fulfill({ contentType: "image/ktx2", body: "not a texture" }),
  );
  const plain = page.waitForRequest(/\/day-2048\.[\w-]+\.webp$/);
  await page.goto("/");
  await plain;
  await expect(page.locator(".scene-viewport canvas")).toHaveAttribute(
    "data-texture-tier",
    "day-2048",
    { timeout: 20000 },
  );
});

test("without its maps the scene leaves a working poster, until the connection returns", async ({
  page,
}) => {
  await page.route(textureRequest, (route) => route.abort());
  const assetAttempt = page.waitForRequest(noiseRequest);
  await page.goto("/lab");
  await assetAttempt;
  await expect(page.locator(".scene-viewport canvas")).toHaveCount(0, {
    timeout: 20000,
  });
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect(page.locator(".scene-viewport__poster")).toHaveCSS(
    "opacity",
    "1",
  );
  await page
    .getByRole("slider", { name: "Axis tilt", exact: true })
    .press("ArrowUp");
  await expect(
    page.getByRole("slider", { name: "Axis tilt", exact: true }),
  ).toHaveValue("23.45");

  await page.unroute(textureRequest);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
});

test("the poster stays visible until the baseline textures have rendered", async ({
  page,
}) => {
  let releaseAssets: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseAssets = resolve;
  });
  await page.route(textureRequest, async (route) => {
    await gate;
    await route.continue();
  });
  const assetAttempt = page.waitForRequest(noiseRequest);
  await page.goto("/lab", { waitUntil: "domcontentloaded" });
  await assetAttempt;
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect(page.locator(".scene-viewport__poster")).toHaveCSS(
    "opacity",
    "1",
  );
  releaseAssets();
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
});

test("context loss reveals the poster", async ({ page }) => {
  await page.goto("/lab");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  const supported = await page
    .locator("canvas")
    .evaluate((canvas: HTMLCanvasElement) => {
      const extension = canvas
        .getContext("webgl2")
        ?.getExtension("WEBGL_lose_context");
      if (!extension) return false;
      extension.loseContext();
      return true;
    });
  test.skip(
    !supported,
    "This browser does not expose deliberate context loss.",
  );
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await expect(page.locator(".scene-viewport canvas")).toHaveCount(0);
});

test("motion preferences preserve the poster and restore a ready scene", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/lab");
  await expect(page.locator(".scene-viewport canvas")).toHaveCount(0);
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "false",
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".scene-viewport__poster")).toHaveCSS(
    "opacity",
    "1",
  );
  await expect(page.locator(".scene-viewport canvas")).toHaveCount(0);
});

test("offscreen rendering pauses and resumes", async ({ page }) => {
  await page.goto("/lab");
  const canvas = page.locator(".scene-viewport canvas");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  // The sticky desktop panel can remain partly visible beside the footer.
  // Give the page enough scroll room to move its entire containing block out.
  await page.evaluate(() => {
    document.body.style.paddingBottom = "120vh";
    window.scrollTo(0, document.body.scrollHeight);
  });
  await expect(canvas).toHaveAttribute("data-animation", "paused");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(canvas).toHaveAttribute("data-animation", "running");
});

test("only a large globe requests the 4K day map", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "Uses a large desktop drawing buffer");
  await page.setViewportSize({ width: 1440, height: 900 });
  const upgrades: string[] = [];
  page.on("request", (request) => {
    if (highResDayRequest.test(request.url())) upgrades.push(request.url());
  });
  await page.goto("/");
  const canvas = page.locator(".scene-viewport canvas");
  await page.evaluate(() => {
    window.__ORBITAL_SCENE_TEST__ = { time: 12, quality: "high" };
  });
  await expect(canvas).toHaveAttribute("data-quality", "high");
  await expect(canvas).toHaveAttribute("data-texture-tier", "day-2048", {
    timeout: 20000,
  });
  // The previous idle upgrade could run as late as five seconds after load.
  await page.waitForTimeout(5100);
  expect(upgrades).toHaveLength(0);

  await page.setViewportSize({ width: 2560, height: 1800 });
  await expect(canvas).toHaveAttribute("data-texture-tier", "day-4096", {
    timeout: 20000,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(canvas).toHaveAttribute("data-texture-tier", "day-4096");
  expect(upgrades).toHaveLength(1);
});

test("quality changes replace textures without retaining old GPU maps", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const canvas = page.locator("canvas");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  await page.evaluate(() => {
    window.__ORBITAL_SCENE_TEST__ = { time: 12, quality: "high" };
  });
  await expect(canvas).toHaveAttribute("data-quality", "high");
  await expect(canvas).toHaveAttribute("data-texture-tier", "day-2048", {
    timeout: 20000,
  });
  await page.evaluate(() => {
    window.__ORBITAL_SCENE_TEST__ = { time: 12, quality: "low" };
  });
  await expect(canvas).toHaveAttribute("data-texture-tier", "day-1024", {
    timeout: 20000,
  });
  await expect(canvas).toHaveAttribute("data-textures", "5", {
    timeout: 10000,
  });
  await expect(canvas).toHaveAttribute("data-quality", "low");
  // Changing an orbital parameter re-renders Canvas. Its DPR prop must preserve
  // the low tier instead of silently restoring the initial medium resolution.
  await page.locator("#tour-obliquityDeg").press("ArrowUp");
  await expect
    .poll(async () =>
      canvas.evaluate(
        (element: HTMLCanvasElement) =>
          element.width / element.getBoundingClientRect().width,
      ),
    )
    .toBeLessThanOrEqual(1.01);
});

test("pausing ambient motion keeps the controls and camera working", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/lab");
  const canvas = page.locator(".scene-viewport canvas");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  await page.getByRole("button", { name: "Pause motion", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-motion", "paused");
  const frozen = await canvas.getAttribute("data-ambient-time");
  const frames = Number((await canvas.getAttribute("data-frames")) ?? 0);
  await page
    .getByRole("button", { name: "Most tilt · 24.5°", exact: true })
    .click();
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "tilt");
  await expect(page.getByRole("slider", { name: "Axis tilt" })).toHaveValue(
    "24.5",
  );
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-frames")))
    .toBeGreaterThan(frames);
  await expect(canvas).toHaveAttribute("data-ambient-time", frozen!);
  await page
    .getByRole("button", { name: "Resume motion", exact: true })
    .click();
  await expect(canvas).toHaveAttribute("data-motion", "running");
  await expect
    .poll(async () => Number(await canvas.getAttribute("data-ambient-time")))
    .toBeGreaterThan(Number(frozen));
});

test("the title scene renders behind the headline", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "hero");
  await page.getByRole("link", { name: "Start the tour", exact: true }).click();
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "idea");
});

test("pointing at a title card previews that motion", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Hover on desktop");
  await page.goto("/");
  await expect(page.locator(".scene-viewport")).toHaveAttribute(
    "data-ready",
    "true",
    { timeout: 20000 },
  );
  await page
    .getByRole("navigation", { name: "Explore a cycle" })
    .getByRole("link", { name: /Stretch/ })
    .hover();
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "shape");
  await page.mouse.move(700, 100);
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "hero");
});

test("a rendered globe holds the place of the scene while it loads", async ({
  page,
}) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(textureRequest, async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const globe = page.locator(".globe-poster img");
  await expect(globe).toBeVisible();
  // naturalWidth is density-corrected for srcset images, so check the file itself.
  await expect
    .poll(() =>
      globe.evaluate(
        (img: HTMLImageElement) =>
          img.complete && img.naturalWidth > 0 && img.currentSrc,
      ),
    )
    .toMatch(/globe-poster-\d+\.[\w-]+\.webp$/);
  // It sits where the live Earth will: centred vertically in the stage.
  const box = (await globe.boundingBox())!;
  const stage = (await page.locator(".scene-viewport").boundingBox())!;
  expect(
    Math.abs(box.y + box.height / 2 - (stage.y + stage.height / 2)),
  ).toBeLessThan(stage.height * 0.08);
  await expect(page.locator(".scene-viewport")).toHaveAttribute("data-ready", "false");
  release();
  await expect(page.locator(".scene-viewport")).toHaveAttribute("data-ready", "true", {
    timeout: 20000,
  });
  await expect(page.locator(".scene-viewport__globe")).toHaveCSS("opacity", "0", {
    timeout: 5000,
  });
});

test("the scene idles at a lower frame rate and wakes when the pointer moves", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "mobile", "Pointer wake on desktop");
  await page.goto("/");
  const canvas = page.locator(".scene-viewport canvas");
  await expect(page.locator(".scene-viewport")).toHaveAttribute("data-ready", "true", {
    timeout: 20000,
  });
  await expect(canvas).toHaveAttribute("data-pace", "idle", { timeout: 10000 });
  await page.mouse.move(900, 400);
  await page.mouse.move(1000, 450, { steps: 5 });
  await expect(canvas).toHaveAttribute("data-pace", "full");
  await expect(canvas).toHaveAttribute("data-pace", "idle", { timeout: 10000 });
});

test("the sunlight map shows while a control moves and can be kept on", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const hook = window.__ORBITAL_SCENE_TEST__!;
    hook.mainProbe = (frame) => {
      (window as unknown as { sunMap: number }).sunMap = (
        frame as { sunMap: number }
      ).sunMap;
    };
  });
  const sunMap = () =>
    page.evaluate(() => (window as unknown as { sunMap: number }).sunMap);
  await page.goto("/lab");
  const viewport = page.locator(".scene-viewport");
  await expect(viewport).toHaveAttribute("data-ready", "true", {
    timeout: 20000,
  });
  const legend = page.locator(".sunlight-legend");
  const keep = page.getByRole("button", { name: "Sunlight map", exact: true });
  await expect(legend).toHaveAttribute("data-visible", "false");
  await expect(keep).toHaveAttribute("aria-pressed", "false");
  expect(await sunMap()).toBe(0);

  // A hand on a control brings the map, in the scene and in the legend.
  const tilt = page.getByRole("slider", { name: "Axis tilt" });
  await tilt.press("ArrowRight");
  await expect(legend).toHaveAttribute("data-visible", "true");
  await expect.poll(sunMap).toBeGreaterThan(0.9);
  // Letting go lets it fade back to the natural globe.
  await expect(legend).toHaveAttribute("data-visible", "false", {
    timeout: 6000,
  });
  await expect.poll(sunMap).toBeLessThan(0.02);

  // A cycle that plays by itself is not a hand on a control.
  await page
    .locator(".parameter-control", { has: tilt })
    .getByRole("button", { name: "Play the cycle", exact: true })
    .click();
  await expect(tilt).not.toHaveValue("23.44");
  await expect(legend).toHaveAttribute("data-visible", "false");
  expect(await sunMap()).toBeLessThan(0.02);

  // The button keeps the map on, and the 65°N mark sits at the reading.
  await keep.click();
  await expect(keep).toHaveAttribute("aria-pressed", "true");
  await expect(legend).toHaveAttribute("data-visible", "true");
  await expect.poll(sunMap).toBeGreaterThan(0.98);
  await page
    .getByRole("button", { name: "Most tilt · 24.5°", exact: true })
    .click();
  // 496 W/m² on a scale that ends at 640.
  await expect(legend.locator(".sunlight-legend__mark")).toHaveAttribute(
    "style",
    /left: 77\.\d+%/,
  );

  // Views that show ice keep the natural globe, even with the map kept on.
  await page
    .getByRole("button", { name: "Peak of the last ice age", exact: true })
    .click();
  await expect(page.locator(".stage")).toHaveAttribute("data-focus", "timeline");
  await expect(legend).toHaveAttribute("data-visible", "false");
  await expect(keep).toHaveCount(0);
  await expect(viewport).toHaveAttribute("data-ready", "true");
});

for (const viewport of [
  { width: 1366, height: 657 },
  { width: 390, height: 664 },
]) {
  test(`labels in the wobble view keep clear of each other at ${viewport.width}×${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/#axis-direction");
    await expect(page.locator(".scene-viewport")).toHaveAttribute(
      "data-ready",
      "true",
      { timeout: 20000 },
    );
    // Where Earth, Autumn and Winter pass the mark for today's summer.
    for (const angle of [72, 192, 288]) {
      await page.locator("#tour-earthPerihelionLongitudeDeg").fill(String(angle));
      await page.waitForTimeout(1400);
      const labels = await page.locator(".space-label").evaluateAll((elements) =>
        elements
          .filter((element) => Number(getComputedStyle(element).opacity) > 0.15)
          .map((element) => {
            const { left, right, top, bottom } = element.getBoundingClientRect();
            return { text: element.textContent, left, right, top, bottom };
          }),
      );
      expect(labels.length).toBeGreaterThanOrEqual(3);
      const covered = labels.flatMap((a, index) =>
        labels
          .slice(index + 1)
          .filter(
            (b) =>
              Math.min(a.right, b.right) > Math.max(a.left, b.left) &&
              Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top),
          )
          .map((b) => `${a.text} and ${b.text} at ${angle}°`),
      );
      expect(covered).toEqual([]);
    }
  });
}
