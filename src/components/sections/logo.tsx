import { cn } from "@/lib/utils";

/** The stacked mark is left-aligned within the existing 826 by 292 logo area. */
export function Logo({ className }: { className?: string }) {
  return (
    <a
      href="/#top"
      className={cn("inline-flex items-center", className)}
      aria-label="TiltShield home"
    >
      <img
        src="/tiltshield-stacked-dark.svg"
        alt="TiltShield"
        width={826}
        height={292}
        className="h-10 w-auto object-contain md:h-11"
      />
    </a>
  );
}
