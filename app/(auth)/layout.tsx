import Link from "next/link";
import { ArrowRight, BarChart3, ShieldCheck, TimerReset } from "lucide-react";
import { BrandLink } from "@/components/ui/logo";
import { buttonVariants } from "@/components/ui/button";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-dvh overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 grid-noise opacity-40 [mask-image:radial-gradient(ellipse_at_22%_12%,black,transparent_64%)]"
      />
      <div className="relative mx-auto grid min-h-dvh max-w-7xl items-center gap-10 px-4 py-8 sm:px-7 md:py-12 lg:grid-cols-[1fr_0.85fr] lg:gap-16 lg:px-10">
        <section className="order-2 mx-auto w-full max-w-xl lg:order-1 lg:mx-0">
          <BrandLink className="text-xl" />
          <div className="mt-10 md:mt-14">
            <p className="eyebrow">A calmer kind of training data</p>
            <h1 className="mt-4 max-w-lg text-4xl font-extrabold leading-[1.02] tracking-[-0.055em] sm:text-5xl">
              Make your logbook <span className="text-accent">work for you.</span>
            </h1>
            <p className="mt-5 max-w-lg text-sm leading-relaxed text-muted sm:text-base">
              Keep your sessions in one place, notice your own patterns, and stay in control of what
              you track. No pressure to fill in every detail.
            </p>
          </div>
          <ul className="mt-8 grid gap-3 sm:grid-cols-3">
            {[
              { icon: TimerReset, label: "Fast session logging" },
              { icon: BarChart3, label: "Transparent trends" },
              { icon: ShieldCheck, label: "Private by default" },
            ].map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-2.5 rounded-xl border border-line bg-surface/75 p-3 text-xs font-semibold">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                  <Icon aria-hidden="true" className="size-4" />
                </span>
                {label}
              </li>
            ))}
          </ul>
          <Link href="/demo" className={`${buttonVariants({ variant: "ghost", size: "sm" })} mt-5 px-0`}>
            Explore the fictional demo <ArrowRight aria-hidden="true" className="size-3.5" />
          </Link>
        </section>

        <aside className="order-1 mx-auto w-full max-w-md lg:order-2">
          {children}
          <p className="mt-5 px-3 text-center text-xs leading-relaxed text-muted">
            Your training data stays in your workspace. Context fields such as sleep and energy are
            optional and never required to log a workout.
          </p>
        </aside>
      </div>
    </div>
  );
}
