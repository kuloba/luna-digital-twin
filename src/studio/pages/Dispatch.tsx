import { Truck } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Orders and trucks: What leaves, when. Stub until the page is built. */
export default function Dispatch({ onClose }: PageProps) {
  return (
    <Page icon={<Truck className="size-5" />} title="Orders and trucks" meta="What leaves, when" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
