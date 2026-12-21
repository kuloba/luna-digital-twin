import { History } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Alert history: What went wrong and what fixed it. Stub until the page is built. */
export default function Incidents({ onClose }: PageProps) {
  return (
    <Page icon={<History className="size-5" />} title="Alert history" meta="What went wrong and what fixed it" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
