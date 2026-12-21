"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartNoAxesColumn,
  Dumbbell,
  FlaskConical,
  History,
  House,
  Settings,
} from "lucide-react";
import { cn } from "@/lib/utils";

const primaryItems = [
  { href: "/today", label: "Today", icon: House },
  { href: "/train", label: "Train", icon: Dumbbell },
  { href: "/history", label: "History", icon: History },
  { href: "/progress", label: "Progress", icon: ChartNoAxesColumn },
  { href: "/experiments", label: "Experiments", icon: FlaskConical },
];

const settingsItem = { href: "/settings", label: "Settings", icon: Settings };

function isActive(pathname: string, href: string) {
  if (href === "/train" && pathname.startsWith("/workouts/")) return true;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main navigation" className="grid gap-1.5">
      {primaryItems.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
              active
                ? "bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--line)]"
                : "text-muted hover:bg-surface-2 hover:text-ink",
            )}
          >
            <span className={cn(
              "grid size-8 shrink-0 place-items-center rounded-lg transition-colors",
              active ? "bg-accent text-accent-ink" : "bg-white/5 text-current group-hover:bg-white/10",
            )}>
              <Icon aria-hidden="true" className="size-[17px]" />
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function SettingsNavLink() {
  const pathname = usePathname();
  const active = isActive(pathname, settingsItem.href);
  const Icon = settingsItem.icon;
  return (
    <Link
      href={settingsItem.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-12 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors",
        active
          ? "bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--line)]"
          : "text-muted hover:bg-surface-2 hover:text-ink",
      )}
    >
      <span className={cn(
        "grid size-8 shrink-0 place-items-center rounded-lg",
        active ? "bg-accent text-accent-ink" : "bg-white/5 text-current",
      )}>
        <Icon aria-hidden="true" className="size-[17px]" />
      </span>
      Settings
    </Link>
  );
}

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main navigation"
      className="mobile-tabbar fixed inset-x-3 bottom-[max(0.7rem,env(safe-area-inset-bottom))] z-30 rounded-2xl border border-line bg-surface/95 px-1.5 py-1.5 md:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {primaryItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-0.5 text-[0.61rem] font-bold transition-colors",
                active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink",
              )}
            >
              <Icon aria-hidden="true" className="size-[18px]" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
