import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Offline",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-xl place-items-center px-4 py-10">
      <div className="surface-card w-full p-6 text-center md:p-8">
        <span className="mx-auto grid size-12 place-items-center rounded-full border border-line bg-surface-2">
          <WifiOff aria-hidden="true" className="size-5 text-accent" />
        </span>
        <h1 className="mt-4 text-xl font-extrabold tracking-tight">You are offline</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          RepLab could not reach the server. Your saved workouts are safe, and any unsaved workout
          edits stay in this device&apos;s local draft until the connection returns.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Reconnect and reload to resume. A full offline read/write queue is planned after the MVP.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Link href="/today" className={buttonVariants({ variant: "primary" })}>
            Try again
          </Link>
          <Link href="/" className={buttonVariants({ variant: "ghost" })}>
            Go home
          </Link>
        </div>
      </div>
    </main>
  );
}
