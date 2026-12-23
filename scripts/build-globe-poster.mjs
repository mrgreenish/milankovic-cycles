// Renders the title globe once and saves it as the loading placeholder.
// Run against a running production server:
//   npm run build && npm run start   (in one terminal)
//   npm run poster:build             (in another; pass a URL to use a different server)
//
// The sprite is the real scene's first frame (Earth, clouds, atmosphere), cropped
// to a circle, so the placeholder and the live scene line up pixel for pixel.
import { chromium } from "@playwright/test";
import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const base = process.argv[2] ?? process.env.POSTER_BASE_URL ?? "http://127.0.0.1:3000";
// The Earth's size scales with the page height, so a tall viewport gives a
// sharp sprite. Its share of the height is what the page uses to size it.
const VIEW = { width: 2880, height: 1800 };
const WIDTHS = [1000, 1600];
const out = resolve("public/images");
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  channel: process.platform === "darwin" ? "chrome" : undefined,
  args:
    process.platform === "darwin"
      ? ["--use-angle=metal", "--enable-webgl", "--ignore-gpu-blocklist"]
      : ["--enable-unsafe-swiftshader"],
});
const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
await context.route("**/_vercel/**", (route) => route.fulfill({ status: 200, body: "" }));
const page = await context.newPage();
await page.addInitScript(() => {
  // Time zero and the top tier: the same state the scene starts in.
  window.__ORBITAL_SCENE_TEST__ = { time: 0, quality: "high" };
  // Keep the drawing buffer so the canvas can be read back after it is shown.
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, attributes) {
    if (typeof type === "string" && type.startsWith("webgl"))
      attributes = { ...attributes, preserveDrawingBuffer: true };
    return getContext.call(this, type, attributes);
  };
});
await page.goto(base + "/", { waitUntil: "networkidle" });
await page.locator('.scene-viewport[data-ready="true"]').waitFor({ timeout: 60000 });
await page.locator('canvas[data-texture-tier="day-4096"]').waitFor({ timeout: 30000 });
await page.waitForTimeout(1500);
const dataUrl = await page.evaluate(() =>
  document.querySelector(".scene-viewport canvas").toDataURL("image/png"),
);
await browser.close();

const frame = Buffer.from(dataUrl.split(",")[1], "base64");
const { data, info } = await sharp(frame)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

// The solid disc is the Earth; the air around it is always a little see-through.
// Bright stars can be solid too, so look for the longest unbroken run of solid
// pixels in each direction: that is the disc's diameter.
function longestRun(lines, length, solid) {
  let best = { size: 0, middle: 0 };
  for (let line = 0; line < lines; line += 1) {
    let start = -1;
    for (let at = 0; at <= length; at += 1) {
      const filled = at < length && solid(line, at);
      if (filled && start < 0) start = at;
      if (!filled && start >= 0) {
        if (at - start > best.size) best = { size: at - start, middle: (start + at - 1) / 2 };
        start = -1;
      }
    }
  }
  return best;
}
const solidAt = (x, y) => data[(y * info.width + x) * 4 + 3] >= 250;
const across = longestRun(info.height, info.width, (y, x) => solidAt(x, y));
const down = longestRun(info.width, info.height, (x, y) => solidAt(x, y));
const cx = across.middle;
const cy = down.middle;
const radius = (across.size + down.size) / 4;
if (Math.abs(across.size - down.size) > radius * 0.02)
  throw new Error(`The globe is not round: ${across.size} by ${down.size} pixels.`);
// Keep the atmosphere glow (it has faded out by 1.05 R) and drop everything past
// it, including stars, which the live scene draws on its own.
const keep = radius * 1.1;
const side = Math.round(keep * 2);
const left = Math.round(cx - keep);
const top = Math.round(cy - keep);
const mask = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><defs><radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0.95" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient></defs><rect width="${side}" height="${side}" fill="url(#g)"/></svg>`,
);
const square = await sharp(frame)
  .extract({ left, top, width: side, height: side })
  .composite([{ input: await sharp(mask).png().toBuffer(), blend: "dest-in" }])
  .png()
  .toBuffer();

const files = [];
for (const width of WIDTHS) {
  const name = `globe-poster-${width}.webp`;
  const buffer = await sharp(square)
    .resize(width, width)
    .webp({ quality: 66, alphaQuality: 80, effort: 6, smartSubsample: true })
    .toBuffer();
  await writeFile(resolve(out, name), buffer);
  files.push({ name, width, bytes: buffer.length });
}

const ratio = side / VIEW.height;
await writeFile(
  resolve("src/components/experience/globePoster.generated.ts"),
  `// Generated by scripts/build-globe-poster.mjs. Do not edit by hand.
${files.map(({ name, width }) => `import poster${width} from "../../../public/images/${name}";`).join("\n")}

// \`ratio\` is the sprite's width as a share of the page height at the title view.
export const GLOBE_POSTER = {
  ratio: ${ratio.toFixed(5)},
  src: poster${files[0].width}.src,
  srcSet: \`${files.map(({ width }) => `\${poster${width}.src} ${width}w`).join(", ")}\`,
} as const;
`,
);
console.log(
  `Earth centre ${cx.toFixed(1)}, ${cy.toFixed(1)}  radius ${radius.toFixed(1)}px  (${((radius * 2) / VIEW.height).toFixed(4)} of the height)`,
);
for (const file of files) console.log(`${file.name}  ${(file.bytes / 1024).toFixed(0)} KB`);
console.log(`sprite ratio ${ratio.toFixed(5)}`);
