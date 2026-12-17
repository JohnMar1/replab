import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-grid size-8 shrink-0 place-items-center rounded-[0.55rem] bg-accent text-accent-ink",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M5 8v8M19 8v8M8.5 6v12M15.5 6v12M8.5 12h7" />
      </svg>
    </span>
  );
}

export function BrandLink({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight", className)}>
      <BrandMark />
      <span>RepLab</span>
    </Link>
  );
}
