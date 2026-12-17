import type { Metadata } from "next";
import { FlaskConical } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata: Metadata = { title: "Experiments" };

export default function ExperimentsPage() {
  return (
    <div className="animate-fade-rise">
      <PageHeader
        eyebrow="Experiments"
        title="Personal experiments"
        description="Define a question, track naturally occurring observations and review results without causal claims."
      />
      <EmptyState
        icon={<FlaskConical aria-hidden="true" className="size-5" />}
        title="No experiments yet"
        description="Experiments with versioned criteria and traceable observations will live here."
      />
    </div>
  );
}
