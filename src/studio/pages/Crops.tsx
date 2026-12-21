import { Sprout } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Crops: Every batch, seed to truck. Stub until the page is built. */
export default function Crops({ onClose }: PageProps) {
  return (
    <Page icon={<Sprout className="size-5" />} title="Crops" meta="Every batch, seed to truck" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
