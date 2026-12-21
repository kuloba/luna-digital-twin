import { LineChart } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Yield: Forecast against plan. Stub until the page is built. */
export default function Yield({ onClose }: PageProps) {
  return (
    <Page icon={<LineChart className="size-5" />} title="Yield" meta="Forecast against plan" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
