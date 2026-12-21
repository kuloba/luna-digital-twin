import { ClipboardList } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Tasks and crews: Who does what today. Stub until the page is built. */
export default function Tasks({ onClose }: PageProps) {
  return (
    <Page icon={<ClipboardList className="size-5" />} title="Tasks and crews" meta="Who does what today" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
