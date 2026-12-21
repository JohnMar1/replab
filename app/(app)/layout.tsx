import Link from "next/link";
import { ArrowUpRight, Plus, Settings } from "lucide-react";
import { BottomNav, SettingsNavLink, SidebarNav } from "@/components/app-nav";
import { OfflineNotice } from "@/components/offline-notice";
import { SignOutButton } from "@/components/sign-out-button";
import { BrandLink } from "@/components/ui/logo";
import { requireUser } from "@/lib/auth/session";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "R";
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-3 focus:text-sm focus:font-bold focus:text-accent-ink"
      >
        Skip to main content
      </a>
      <aside className="app-sidebar sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-line px-4 py-5 md:flex">
        <div className="px-2">
          <BrandLink href="/today" className="text-xl" />
          <p className="mt-1.5 pl-10 text-[0.65rem] font-medium tracking-wide text-muted">
            YOUR PERSONAL TRAINING LAB
          </p>
        </div>
        <div className="mt-9">
          <p className="mb-2 px-3 font-mono text-[0.62rem] font-bold uppercase tracking-[0.18em] text-muted">
            Workspace
          </p>
          <SidebarNav />
        </div>
        <Link
          href="/routines/new"
          className="mt-7 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-sm font-bold text-accent-ink shadow-lg shadow-black/10 transition-transform hover:-translate-y-0.5"
        >
          <Plus aria-hidden="true" className="size-4" />
          Build a routine
        </Link>
        <div className="mt-auto grid min-w-0 gap-2.5 pt-6">
          <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-line bg-surface/70 px-2.5 py-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft font-mono text-xs font-bold text-accent">
              {initials(user.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{user.name}</span>
              <span className="block truncate text-[0.68rem] text-muted">{user.email}</span>
            </span>
            <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0 text-muted" />
          </div>
          <SettingsNavLink />
          <SignOutButton />
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col pb-24 md:pb-0">
        <header className="sticky top-0 z-20 flex min-h-[4.25rem] items-center justify-between gap-3 border-b border-line bg-bg/88 px-4 backdrop-blur-xl sm:px-6 lg:px-9">
          <div className="md:hidden">
            <BrandLink href="/today" className="text-lg" />
          </div>
          <div className="hidden items-center gap-3 md:flex">
            <span className="grid size-9 place-items-center rounded-xl border border-line bg-surface text-accent">
              <span className="size-2 rounded-full bg-accent shadow-[0_0_0_4px_var(--accent-soft)]" />
            </span>
            <div>
              <p className="font-mono text-[0.62rem] font-bold uppercase tracking-[0.16em] text-muted">
                Training workspace
              </p>
              <p className="text-sm font-bold tracking-tight">Your own data. Your own pace.</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Link
              href="/train"
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-accent-ink shadow-sm transition-transform hover:-translate-y-0.5 md:hidden"
            >
              <Plus aria-hidden="true" className="size-4" />
              Train
            </Link>
            <Link
              href="/settings"
              className="grid size-10 place-items-center rounded-xl border border-transparent text-muted transition-colors hover:border-line hover:bg-surface hover:text-ink"
              aria-label="Settings"
            >
              <Settings aria-hidden="true" className="size-[19px]" />
            </Link>
            <SignOutButton compact className="md:hidden" />
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1440px] min-w-0 flex-1 px-4 py-6 sm:px-6 md:py-9 lg:px-10">
          {children}
        </main>
      </div>

      <BottomNav />
      <OfflineNotice />
    </div>
  );
}
