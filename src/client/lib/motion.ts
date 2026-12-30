/** Checked every time, as the setting can change while the page is open. */
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
