import { ListChecks } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Procedures: Step-by-step, on the floor. Stub until the page is built. */
export default function Sops({ onClose }: PageProps) {
  return (
    <Page icon={<ListChecks className="size-5" />} title="Procedures" meta="Step-by-step, on the floor" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
