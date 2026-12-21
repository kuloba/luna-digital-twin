import { Bug } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Pests and scouting: What cameras and scouts found. Stub until the page is built. */
export default function Ipm({ onClose }: PageProps) {
  return (
    <Page icon={<Bug className="size-5" />} title="Pests and scouting" meta="What cameras and scouts found" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
