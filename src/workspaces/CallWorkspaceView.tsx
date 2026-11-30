import type { ReactNode } from "react";
import type { CallView, CustomerProfile, InsightsSnapshot, Quote, QuoteCompare } from "../api/client";
import type { TabId } from "../machines/presentation";
import type { CrmGatherSnapshot } from "../state/crmScrapeSimulation";
import { CallWorkspace } from "../components/CallWorkspace";
import type { TranscriptLine } from "../components/LiveTranscript";

type Props = {
  call: CallView;
  lines: TranscriptLine[];
  profile: CustomerProfile | null;
  durationLabel: string;
  muted: boolean;
  ptt: boolean;
  busy: boolean;
  txState: string;
  agentReply: string;
  agentState: string;
  tab: TabId;
  onTab: (t: TabId) => void;
  insights: InsightsSnapshot | null;
  quotes: Quote[];
  compare: QuoteCompare | null;
  crmGather?: CrmGatherSnapshot | null;
  composer: ReactNode;
  error?: string | null;
  onMute: () => void;
  onHangup: () => void;
  onPTTStart: () => void;
  onPTTEnd: () => void;
  onOpenCRM: () => void;
};

export function CallWorkspaceView(props: Props) {
  return <CallWorkspace {...props} browserOverlay={null} />;
}
