import { LayoutGrid } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Space planning: Batches by room and week. Stub until the page is built. */
export default function Planning({ onClose }: PageProps) {
  return (
    <Page icon={<LayoutGrid className="size-5" />} title="Space planning" meta="Batches by room and week" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
