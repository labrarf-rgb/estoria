/**
 * The app's own icon, for use inside the app.
 *
 * Served from `public/` rather than imported, and built by the same script as
 * the browser tab, install and dock icons (`art/icon.svg` → `npm run icons`),
 * so there is one piece of artwork with one place to change it. `BASE_URL`
 * keeps it correct under the production `/estoria/` path.
 *
 * This is the sheet alone (`icon-mark.svg`), without the sand tile the other
 * icons sit on: every caller already puts it inside a bordered circle, and the
 * tile inside that would box it twice.
 */
export function AppIcon({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}icon-mark.svg`}
      alt=""
      aria-hidden
      width={size}
      height={size}
      className={`shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
