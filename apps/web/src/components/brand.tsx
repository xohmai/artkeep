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

/** GitHub 标志：和官网保持同一套轮廓。 */
export function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={cn("shrink-0", className)}>
      <path
        fill="currentColor"
        d="M12 .7a11.6 11.6 0 0 0-3.67 22.61c.58.11.79-.25.79-.56l-.01-2.16c-3.23.7-3.91-1.37-3.91-1.37-.52-1.35-1.29-1.7-1.29-1.7-1.05-.72.08-.7.08-.7 1.17.08 1.78 1.2 1.78 1.2 1.04 1.77 2.72 1.26 3.38.96.1-.75.4-1.26.74-1.55-2.58-.29-5.29-1.29-5.29-5.74 0-1.27.45-2.3 1.19-3.12-.12-.29-.52-1.47.11-3.07 0 0 .98-.32 3.19 1.19a11 11 0 0 1 5.81 0c2.21-1.51 3.18-1.19 3.18-1.19.64 1.6.24 2.78.12 3.07a4.5 4.5 0 0 1 1.19 3.12c0 4.46-2.72 5.45-5.3 5.73.41.36.78 1.07.78 2.16l-.02 3.17c0 .31.21.68.8.56A11.6 11.6 0 0 0 12 .7Z"
      />
    </svg>
  );
}
