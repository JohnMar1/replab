import type { Metadata } from "next";
import { History } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata: Metadata = { title: "History" };

export default function HistoryPage() {
  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="History"
        title="Workout history"
        description="Review finished sessions, their sets and the context attached to them."
      />
      <EmptyState
        icon={<History aria-hidden="true" className="size-5" />}
        title="No finished workouts yet"
        description="Completed workouts will be listed here with their exercises, sets and check-in context."
      />
    </div>
  );
}
