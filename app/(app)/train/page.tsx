import type { Metadata } from "next";
import { Dumbbell } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata: Metadata = { title: "Train" };

export default function TrainPage() {
  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Train"
        title="Routines & active workout"
        description="Build routines, start a session and log sets as you train."
      />
      <EmptyState
        icon={<Dumbbell aria-hidden="true" className="size-5" />}
        title="No active workout"
        description="Your routine library and workout logger live here. They arrive in the next milestone of the build."
      />
    </div>
  );
}
