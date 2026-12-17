import { checkInDetailRows } from "@/lib/context/labels";
import type { CheckInDTO } from "@/lib/context/check-ins";

export function CheckInSummary({ checkIn }: { checkIn: CheckInDTO }) {
  const rows = checkInDetailRows(checkIn);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold">Pre-workout check-in</h3>
        {checkIn.retrospective ? (
          <span className="rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[0.68rem] font-semibold text-warn">
            Retrospective entry
          </span>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted">No context fields were recorded. The check-in is empty.</p>
      ) : (
        <dl className="mt-3 grid gap-x-6 gap-y-2.5 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className={row.label === "Notes" ? "sm:col-span-2" : undefined}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{row.label}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-sm">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
