import { Settings as SettingsIcon } from "lucide-react";
import { EmptyState, Page } from "@/studio/kit";
import type { PageProps } from "@/studio/registry";

/** Settings: units, thresholds, notifications. Stub until the page is built. */
export default function Settings({ onClose }: PageProps) {
  return (
    <Page icon={<SettingsIcon className="size-5" />} title="Settings" meta="Units, thresholds, notifications" onClose={onClose}>
      <EmptyState title="Nothing here yet" body="This page is being built." />
    </Page>
  );
}
