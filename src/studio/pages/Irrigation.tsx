import { Droplets } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Water and feed: Tanks, shots and drain. Stub until the page is built. */
export default function Irrigation({ onClose }: PageProps) {
  return (
    <Page icon={<Droplets className="size-5" />} title="Water and feed" meta="Tanks, shots and drain" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
