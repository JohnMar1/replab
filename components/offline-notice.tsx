"use client";

import { useSyncExternalStore } from "react";
import { CloudOff } from "lucide-react";

function subscribe(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function isOnline() {
  return window.navigator.onLine !== false;
}

function isOnlineOnServer() {
  return true;
}

/**
 * Accessible connection toast shown across the signed-in workspace. Device
 * draft recovery and retry live in the workout logger; this notice sets
 * expectations while the browser reports no network connection.
 */
export function OfflineNotice() {
  const online = useSyncExternalStore(subscribe, isOnline, isOnlineOnServer);
  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[5.25rem] z-40 mx-auto flex max-w-md items-start gap-2.5 rounded-xl border border-warn/45 bg-surface px-3.5 py-3 text-sm text-ink shadow-[var(--shadow)] md:bottom-6"
    >
      <CloudOff aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warn" />
      <p className="leading-relaxed">
        <span className="font-semibold text-warn">You are offline.</span> Existing data stays
        visible. Workout edits are kept as a local draft on this device and save when you reconnect.
      </p>
    </div>
  );
}
