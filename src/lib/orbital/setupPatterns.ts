/**
 * The values a shared lab link may carry to get a page and preview of its own.
 *
 * next.config.ts matches the query with these before it sends a link to
 * `app/[locale]/lab/setup`, and that page checks its address against them
 * again. Each address is rendered once and kept, so without a limit anyone
 * could fill the cache with made-up ones. The patterns allow the lab's own
 * limits (LAB_BOUNDS and the timeline's ends) and no more decimals than the
 * lab writes. Any other link still opens the plain lab.
 *
 * Kept free of imports because next.config.ts loads this file, and of
 * lookaheads because Vercel's router matches the same text.
 */
export const SETUP_PATTERNS = {
  /** -800 to 100 thousand years, to one decimal. */
  t: "-?[1-9]?\\d(?:\\.\\d)?|-[1-7]\\d\\d(?:\\.\\d)?|-800(?:\\.0)?|100(?:\\.0)?",
  /** 0 to 0.058, to six decimals. */
  e: "0(?:\\.0(?:[0-4]\\d{0,4}|5(?:[0-7]\\d{0,3}|80{0,3})?)?)?",
  /** 22 to 24.6 degrees, to four decimals. */
  o: "2[23](?:\\.\\d{1,4})?|24(?:\\.(?:[0-5]\\d{0,3}|60{0,3}))?",
  /** 0 to 359.999 degrees, to three decimals. */
  p: "(?:[1-9]?\\d|[12]\\d\\d|3[0-5]\\d)(?:\\.\\d{1,3})?",
} as const;

export type SetupKey = keyof typeof SETUP_PATTERNS;

export function isSetupValue(key: SetupKey, value: string) {
  return new RegExp(`^(?:${SETUP_PATTERNS[key]})$`).test(value);
}
