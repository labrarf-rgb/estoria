/**
 * Estoria's mark (option r13-6 in docs/icon): a pen nib whose slit is a map
 * pin, in ink and paper with the Estoria green pin.
 *
 * Colours come from CSS variables (`--nib`, `--pin`, `--cut`), set in index.css
 * per `data-theme`, so the mark follows the app's own theme setting, not just
 * the OS one. `--cut` is the band across the nib and the hole in the pin: it
 * takes the colour of whatever the mark sits on, so they read as cut-outs.
 *
 * Drawn inline rather than loaded from public/, so it needs no service-worker
 * precache entry to show offline (the Recovery and Crash screens use it), and
 * with no ids, because the toolbar draws its brand twice (live, and again in
 * the hidden measurer).
 */
export function NibMark({ size }: { size: number }) {
  return (
    <svg viewBox="19 20.5 70 70" width={size} height={size} className="block" aria-hidden>
      <path
        d="M44.5 25H63.5A3 3 0 0 1 66.5 28V36L72.5 47.5Q73 52.5 70 58L54 86L38 58Q35 52.5 35.5 47.5L41.5 36V28A3 3 0 0 1 44.5 25Z"
        style={{ fill: "var(--nib)" }}
      />
      <path d="M41.5 38.5H66.5" strokeWidth="2.6" style={{ stroke: "var(--cut)" }} />
      <path
        d="M54 67.4C52.56 63.08 47.16 59.84 47.16 53A6.84 6.84 0 1 1 60.84 53C60.84 59.84 55.44 63.08 54 67.4Z"
        style={{ fill: "var(--pin)" }}
      />
      <circle cx="54" cy="53" r="2.74" style={{ fill: "var(--cut)" }} />
      <path d="M54 66V82" strokeWidth="2.6" strokeLinecap="round" style={{ stroke: "var(--pin)" }} />
    </svg>
  );
}

/**
 * The small icon beside the Estoria name in the toolbar: the nib on its tile.
 * The tile swaps with the theme (`.brand-tile` in index.css): the dark tile
 * with a paper nib on the light bar, the light tile with an ink nib on the dark
 * bar, so the icon stands out on both.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="brand-tile flex shrink-0 items-center justify-center overflow-hidden rounded-[23%]"
      style={{ width: size, height: size }}
    >
      <NibMark size={size} />
    </span>
  );
}
