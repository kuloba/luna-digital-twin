import { Wrench } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Equipment: Health and service. Stub until the page is built. */
export default function Equipment({ onClose }: PageProps) {
  return (
    <Page icon={<Wrench className="size-5" />} title="Equipment" meta="Health and service" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
