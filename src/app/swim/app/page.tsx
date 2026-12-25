import type { Metadata } from "next";
import { membersDownload } from "@/lib/members-download";
import DownloadView from "./DownloadView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AQA Members",
  description: "Application AQA Members pour Android",
};

export default function MembersAppPage() {
  return <DownloadView download={membersDownload()} />;
}
