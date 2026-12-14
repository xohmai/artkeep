import { cn } from "@/lib/utils";

/** 品牌标志：三层叠放的纸页，和官网、favicon 保持一致。 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("shrink-0", className)}>
      <path d="M16 3.5 29.5 10 16 16.5 2.5 10Z" fill="var(--copper-300)" />
      <path
        d="M2.5 16 16 22.5 29.5 16"
        fill="none"
        stroke="var(--brand-stroke)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity=".72"
      />
      <path
        d="M2.5 21.5 16 28 29.5 21.5"
        fill="none"
        stroke="var(--brand-stroke)"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity=".36"
      />
    </svg>
  );
}

export function Brand({ className, markClassName }: { className?: string; markClassName?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <BrandMark className={cn("size-7", markClassName)} />
      <span className="font-serif text-[19px] leading-none font-semibold tracking-[0.02em] text-foreground">Artkeep</span>
    </span>
  );
}
