import { Minus, X } from "lucide-react";
import type { ReactNode } from "react";
import {
  ActivityChip,
  ActivityStack,
  Badge,
  IconButton,
  StatusIndicator,
} from "../ui";

type Props = {
  statusMessage: string;
  backendOK: boolean | null;
  wsOK: boolean;
  mediaStatus: string | null;
  audioAdapter: string;
  callActive: boolean;
  /** Show the "Call" chip that leads back to the call (off while the call screen is open). */
  showCallChip?: boolean;
  listening: boolean;
  busy: boolean;
  activeTurnId: string | null;
  onInterrupt: () => void;
  onCollapse: () => void;
  onReturnToCall?: () => void;
  trailing?: ReactNode;
};

export function ApplicationHeader({
  statusMessage,
  backendOK,
  wsOK,
  mediaStatus,
  audioAdapter,
  callActive,
  showCallChip = callActive,
  listening,
  busy,
  activeTurnId,
  onInterrupt,
  onCollapse,
  onReturnToCall,
  trailing,
}: Props) {
  const liveOk = wsOK && backendOK !== false;

  return (
    <header className="app-header topbar drag">
      <div className="app-header-leading no-drag">
        <StatusIndicator
          tone={liveOk ? "ok" : "bad"}
          title={
            backendOK === false ? "Backend down" : wsOK ? "Live" : "Disconnected"
          }
          label={
            backendOK === false ? "Backend down" : liveOk ? "Live" : "Disconnected"
          }
        />
        <IconButton
          label={callActive ? "Finish the call first" : "Minimize to face"}
          disabled={callActive}
          onClick={onCollapse}
        >
          <Minus aria-hidden size={16} />
        </IconButton>
        <div className="titles">
          <div className="brand">Amor</div>
          <div className="sub app-header-status">{statusMessage}</div>
          <ActivityStack>
            {callActive && showCallChip ? (
              <ActivityChip kind="calling" label="Call" onClick={onReturnToCall} />
            ) : null}
            {listening ? <ActivityChip kind="listening" label="Listening" /> : null}
            {busy ? <ActivityChip kind="thinking" label="Working" /> : null}
          </ActivityStack>
        </div>
      </div>

      <div className="spacer" />

      <div className="app-header-actions no-drag">
        {audioAdapter === "webrtc" && mediaStatus ? (
          <Badge tone={mediaStatus === "connected" ? "success" : "info"}>
            MEDIA {mediaStatus}
          </Badge>
        ) : null}
        {busy || activeTurnId ? (
          <IconButton
            label="Cancel agent turn (does not hang up)"
            onClick={onInterrupt}
          >
            <X aria-hidden size={16} />
          </IconButton>
        ) : null}
        {trailing}
      </div>
    </header>
  );
}
