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
    <nav aria-label="Main navigation" className="grid gap-1">
      {primaryItems.map((item) => {
        const Icon = item.icon;
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
              active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink",
            )}
          >
            <Icon aria-hidden="true" className="size-[18px]" />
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
        "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors",
        active ? "bg-accent-soft text-accent" : "text-muted hover:bg-surface-2 hover:text-ink",
      )}
    >
      <Icon aria-hidden="true" className="size-[18px]" />
      Settings
    </Link>
  );
}

export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1 backdrop-blur md:hidden"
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
                "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[0.66rem] font-semibold transition-colors",
                active ? "text-accent" : "text-muted hover:text-ink",
              )}
            >
              <Icon aria-hidden="true" className="size-[19px]" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
