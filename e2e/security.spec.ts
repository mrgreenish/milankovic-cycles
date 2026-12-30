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
    const textures: string[] = [];
    page.on("request", (request) => {
      const name = /\/((?:day|detail|night|clouds)-\d+)\..*\.(\w+)$/.exec(
        request.url(),
      );
      if (name) textures.push(name[2]);
    });
    await page.addInitScript(() => {
      window.__ORBITAL_SCENE_TEST__ = { time: 12, quality: "medium" };
      addEventListener("securitypolicyviolation", (event) =>
        console.log(
          `csp-violation ${event.effectiveDirective} ${event.blockedURI}`,
        ),
      );
    });
    await page.goto(path);
    if (path !== "/about") {
      await expect(page.locator(".scene-viewport")).toHaveAttribute(
        "data-ready",
        "true",
        { timeout: 20000 },
      );
      // A blocked decoder shows only as a late switch to the plain images.
      expect(new Set(textures).size, textures.join()).toBe(1);
    }
    expect(blocked).toEqual([]);
  });
}
