import Link from "next/link";
import { LogOut } from "lucide-react";
import { signOutAction } from "@/app/actions/auth";
import { BottomNav, SettingsNavLink, SidebarNav } from "@/components/app-nav";
import { BrandLink } from "@/components/ui/logo";
import { Button } from "@/components/ui/button";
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
    <div className="min-h-dvh md:grid md:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface p-4 md:flex">
        <BrandLink href="/today" className="px-2 py-1" />
        <div className="mt-7">
          <SidebarNav />
        </div>
        <div className="mt-auto grid gap-2">
          <div className="flex items-center gap-2.5 rounded-lg border border-line bg-bg px-2.5 py-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft font-mono text-xs font-bold text-accent">
              {initials(user.name)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{user.name}</span>
              <span className="block truncate text-xs text-muted">{user.email}</span>
            </span>
          </div>
          <SettingsNavLink />
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" size="md" className="w-full justify-start px-3 font-medium">
              <LogOut aria-hidden="true" className="size-[18px]" />
              Sign out
            </Button>
          </form>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col pb-[74px] md:pb-0">
        <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-bg/90 px-4 backdrop-blur md:min-h-16 md:px-8">
          <div className="md:hidden">
            <BrandLink href="/today" className="text-base" />
          </div>
          <p className="hidden font-mono text-xs uppercase tracking-[0.14em] text-muted md:block">
            Training workspace
          </p>
          <div className="flex items-center gap-1">
            <Link
              href="/settings"
              className="grid size-11 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              aria-label="Settings"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-[19px]">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </Link>
            <form action={signOutAction} className="md:hidden">
              <Button type="submit" variant="ghost" size="sm" className="px-2.5">
                <LogOut aria-hidden="true" className="size-4" />
                <span className="sr-only sm:not-sr-only">Sign out</span>
              </Button>
            </form>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-10">
          {children}
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
