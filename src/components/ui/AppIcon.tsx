import { NibMark } from "@/components/ui/BrandMark";

/**
 * The app's own icon, for use inside the app: the nib mark (r13-6) without a
 * tile. Every caller already puts it inside a bordered `bg-card` circle, and a
 * tile inside that would box it twice.
 *
 * With no tile, the nib takes the colours that read on the circle
 * (`.app-mark` in index.css): ink on the light card, paper on the dark one.
 */
export function AppIcon({ size = 36, className = "" }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={`app-mark shrink-0 select-none ${className}`} style={{ width: size, height: size }}>
      <NibMark size={size} />
    </span>
  );
}
