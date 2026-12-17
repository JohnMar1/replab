export default function AppLoading() {
  return (
    <div className="animate-pulse" role="status" aria-label="Loading page">
      <div className="h-3 w-24 rounded bg-surface-2" />
      <div className="mt-3 h-9 w-64 max-w-full rounded bg-surface-2" />
      <div className="mt-2 h-4 w-96 max-w-full rounded bg-surface-2" />
      <div className="mt-7 grid gap-4 md:grid-cols-2">
        <div className="h-40 rounded-[0.9rem] border border-line bg-surface" />
        <div className="h-40 rounded-[0.9rem] border border-line bg-surface" />
      </div>
      <span className="sr-only">Loading…</span>
    </div>
  );
}
