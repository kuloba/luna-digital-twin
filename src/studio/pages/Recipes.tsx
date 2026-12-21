import { Thermometer } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Climate recipes: Setpoints through the day. Stub until the page is built. */
export default function Recipes({ onClose }: PageProps) {
  return (
    <Page icon={<Thermometer className="size-5" />} title="Climate recipes" meta="Setpoints through the day" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
