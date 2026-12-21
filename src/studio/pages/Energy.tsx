import { Zap } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Energy: Power, heat and CO2. Stub until the page is built. */
export default function Energy({ onClose }: PageProps) {
  return (
    <Page icon={<Zap className="size-5" />} title="Energy" meta="Power, heat and CO2" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
