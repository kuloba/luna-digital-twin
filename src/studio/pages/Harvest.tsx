import { Scissors } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Harvest plan: Rows, crews and hours. Stub until the page is built. */
export default function Harvest({ onClose }: PageProps) {
  return (
    <Page icon={<Scissors className="size-5" />} title="Harvest plan" meta="Rows, crews and hours" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
