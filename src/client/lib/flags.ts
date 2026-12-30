/** Emoji flag for an ISO 3166-1 alpha-2 code, or null where this device would show letters instead. */
export function flagEmoji(iso2: string | null): string | null {
  if (!iso2) return null;
  const flag = String.fromCodePoint(...[...iso2].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  let ok = drawable.get(iso2);
  if (ok === undefined) drawable.set(iso2, (ok = canDraw(flag)));
  return ok ? flag : null;
}

const drawable = new Map<string, boolean>();
let ctx: CanvasRenderingContext2D | null | undefined;
let flagWidth = 0; // width of a flag this device certainly draws; 0 = it has none

/**
 * Windows has no flag emoji and shows the two letters ("FR"). Letters take the text colour, so black
 * text with coloured pixels means a real flag. Checked with France, then each flag must also be as
 * narrow as that one: a flag missing from an otherwise good font falls back to two wide symbols.
 */
function canDraw(flag: string): boolean {
  if (ctx === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 40;
    ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (ctx) {
      ctx.font = "24px sans-serif";
      ctx.textBaseline = "top";
      // The plain letter guards against browsers that return noise from canvases for privacy.
      if (hasColour(ctx, "\u{1F1EB}\u{1F1F7}") && !hasColour(ctx, "F")) flagWidth = ctx.measureText("\u{1F1EB}\u{1F1F7}").width;
    }
  }
  return !!ctx && flagWidth > 0 && ctx.measureText(flag).width < flagWidth * 1.2;
}

function hasColour(c: CanvasRenderingContext2D, text: string): boolean {
  c.clearRect(0, 0, 40, 40);
  c.fillStyle = "#000";
  c.fillText(text, 2, 4);
  const px = c.getImageData(0, 0, 40, 40).data;
  for (let i = 0; i < px.length; i += 4)
    if (px[i + 3] > 200 && Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 60) return true;
  return false;
}
