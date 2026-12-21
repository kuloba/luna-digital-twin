import { Users } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** People and access: Who can see and change what. Stub until the page is built. */
export default function People({ onClose }: PageProps) {
  return (
    <Page icon={<Users className="size-5" />} title="People and access" meta="Who can see and change what" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
