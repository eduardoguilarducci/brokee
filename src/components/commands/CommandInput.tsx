import { useComposerDraft } from "../../hotui";
import type { WorkspaceView } from "../../state/workspaceNavigation";
import { Composer } from "../Composer";

export type CommandInputContext = WorkspaceView["type"];

type Props = {
  workspaceType: CommandInputContext;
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
  if (callActive) return "Ask Amor during the call…";
  switch (type) {
    case "home":
      return "Ask Amor anything…";
    case "agent":
      return "Give additional instructions…";
    case "browser":
      return "What should I do next?";
    case "lessons":
      return "Ask Amor about a lesson…";
    case "settings":
      return "Ask Amor anything…";
    case "agents":
      return "Ask Amor about your agents…";
    case "calls":
      return "Ask Amor during the call…";
    case "post_call":
      return "Ask Amor about this call…";
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

export function CommandInput({
  workspaceType,
  onSubmit,
  busy = false,
  onCancel,
  voiceListening = false,
  voiceSupported = true,
  onVoiceToggle,
  callActive = false,
  autoFocus = false,
}: Props) {
  const [value, onChange] = useComposerDraft();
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
