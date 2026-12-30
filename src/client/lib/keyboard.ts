// Is this person finding their way around with the keyboard? Typing in a text box doesn't count, so a
// student who typed a nickname and then uses the mouse isn't shown the keyboard help.

let keyboard = false;
const NAV_KEYS = new Set(["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

window.addEventListener("keydown", (e) => {
  if (e.key === "Tab" || (NAV_KEYS.has(e.key) && !(e.target as Element | null)?.closest?.("input, select, textarea"))) keyboard = true;
}, true);
window.addEventListener("pointerdown", () => { keyboard = false; }, true);

export const usingKeyboard = () => keyboard;
