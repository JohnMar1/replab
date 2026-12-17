import type { Metadata } from "next";
import { ChartNoAxesColumn } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata: Metadata = { title: "Progress" };

export default function ProgressPage() {
  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Progress"
        title="Performance & context explorer"
        description="Estimated 1RM trends, personal records and observational comparisons."
      />
      <EmptyState
        icon={<ChartNoAxesColumn aria-hidden="true" className="size-5" />}
        title="Nothing to compare yet"
        description="Log a few completed workouts with optional check-ins, then compare performance across conditions here."
      />
    </div>
  );
}
