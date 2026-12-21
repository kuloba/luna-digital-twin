import { ShieldCheck } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Food safety: Trace, swabs, checks. Stub until the page is built. */
export default function Safety({ onClose }: PageProps) {
  return (
    <Page icon={<ShieldCheck className="size-5" />} title="Food safety" meta="Trace, swabs, checks" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
