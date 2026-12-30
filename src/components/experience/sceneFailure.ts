/**
 * Why the page falls back to the still diagram: the browser could not draw the
 * scene, or its code or its first maps never arrived.
 */
export type SceneFailure = "webgl" | "code" | "maps";
