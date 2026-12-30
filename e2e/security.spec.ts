import { expect, test } from "@playwright/test";

test("pages and files carry the security headers", async ({
  request,
  isMobile,
}) => {
  test.skip(isMobile, "no browser involved");
  for (const path of [
    "/",
    "/lab?t=-21",
    "/nl/learn",
    "/card/home.jpg",
    "/manifest.json",
    "/no-such-page",
  ]) {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"], path).toContain(
      "default-src 'self'",
    );
    expect(headers["content-security-policy"], path).toContain(
      "frame-ancestors 'self'",
    );
    expect(headers, path).toMatchObject({
      "x-content-type-options": "nosniff",
      "x-frame-options": "SAMEORIGIN",
      "referrer-policy": "strict-origin-when-cross-origin",
      "permissions-policy": "camera=(), microphone=(), geolocation=()",
    });
  }
});

for (const path of ["/", "/lab?t=-21", "/about"]) {
  test(`${path} needs nothing its security policy blocks`, async ({ page }) => {
    const blocked: string[] = [];
    // Workers report here too; the page's own event below misses them.
    page.on("pageerror", (error) => blocked.push(error.message));
    page.on("console", (message) => {
      const text = message.text();
      if (/Content Security Policy/i.test(text)) blocked.push(text);
      const violation = /^csp-violation (.*)/.exec(text);
      if (violation) blocked.push(violation[1]);
    });
    const plain: string[] = [];
    page.on("request", (request) => {
      const name = /\/((?:day|detail|night|clouds)-2048)\..*\.webp$/.exec(
        request.url(),
      );
      if (name) plain.push(name[1]);
    });
    await page.addInitScript(() => {
      window.__ORBITAL_SCENE_TEST__ = { time: 12, quality: "medium" };
      addEventListener("securitypolicyviolation", (event) =>
        console.log(
          `csp-violation ${event.effectiveDirective} ${event.blockedURI}`,
        ),
      );
    });
    // Wide enough for the title's globe to ask for the maps that need the decoder.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    if (path !== "/about")
      await expect(page.locator(".scene-viewport")).toHaveAttribute(
        "data-ready",
        "true",
        { timeout: 20000 },
      );
    if (path === "/") {
      // The first maps are plain images, so the scene shows without the decoder
      // too. A blocked one shows only in the sharper maps: they never come into
      // use, or arrive as plain images.
      await expect(page.locator(".scene-viewport canvas")).toHaveAttribute(
        "data-texture-tier",
        "day-2048",
        { timeout: 20000 },
      );
      expect(plain).toEqual([]);
    }
    expect(blocked).toEqual([]);
  });
}
