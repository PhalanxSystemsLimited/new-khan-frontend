import { IMAGE_WIDTHS } from "../data/imageWidths";

/**
 * Props for a photo in public/images that also exists in smaller copies (<name>-640w.webp ...): src plus srcSet and
 * sizes, so a phone downloads a phone-sized file and a large screen the original. sizes says how wide the photo is
 * shown, in screen widths (vw: unaffected by the desktop zoom); err on the large side.
 * A photo without copies (an address typed in the content editor, say) gets just its src, as before.
 */
export function responsive(src, sizes = "100vw") {
  const widths = IMAGE_WIDTHS[src];
  if (!widths) return { src };
  const last = widths.length - 1;
  const srcSet = widths.map((w, i) => `${i === last ? src : src.replace(/\.webp$/, `-${w}w.webp`)} ${w}w`).join(", ");
  return { src, srcSet, sizes };
}
