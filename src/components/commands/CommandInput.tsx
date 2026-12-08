import { Composer } from "../Composer";
import type { WorkspaceView } from "../../state/workspaceNavigation";

export type CommandInputContext = WorkspaceView["type"];

type Props = {
  workspaceType: CommandInputContext;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  busy?: boolean;
  onCancel?: () => void;
  voiceListening?: boolean;
  voiceSupported?: boolean;
  onVoiceToggle?: () => void;
  callActive?: boolean;
  autoFocus?: boolean;
};

function placeholderFor(type: CommandInputContext, callActive: boolean): string {
  if (callActive) return "Ask Brokee during the call…";
  switch (type) {
    case "home":
      return "Ask Brokee anything…";
    case "agent":
      return "Give additional instructions…";
    case "browser":
      return "What should I do next?";
    case "settings":
      return "Ask Brokee anything…";
    case "agents":
      return "Ask Brokee about your agents…";
    case "calls":
      return "Ask Brokee during the call…";
    case "post_call":
      return "Ask Brokee about this call…";
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

export function CommandInput({
  workspaceType,
  value,
  onChange,
  onSubmit,
  busy = false,
  onCancel,
  voiceListening = false,
  voiceSupported = true,
  onVoiceToggle,
  callActive = false,
  autoFocus = false,
}: Props) {
  const onCall = callActive || workspaceType === "calls";
  // Dial lives on the Calls desk — never on home.
  const showDial = false;
  const showChips = workspaceType === "home" && !onCall;

  return (
    <Composer
      value={value}
      onChange={onChange}
      onSubmit={onSubmit}
      busy={busy}
      onCancel={onCancel}
      voiceListening={voiceListening}
      voiceSupported={voiceSupported}
      onVoiceToggle={onVoiceToggle}
      voiceDisabled={onCall}
      voiceDisabledReason="Voice commands are unavailable during an active call."
      autoFocus={autoFocus}
      showChips={showChips}
      showDial={showDial}
      placeholder={placeholderFor(workspaceType, callActive)}
    />
  );
}
