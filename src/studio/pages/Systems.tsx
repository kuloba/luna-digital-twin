import { Cpu } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Connected systems: Sensors, controllers, edge. Stub until the page is built. */
export default function Systems({ onClose }: PageProps) {
  return (
    <Page icon={<Cpu className="size-5" />} title="Connected systems" meta="Sensors, controllers, edge" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
