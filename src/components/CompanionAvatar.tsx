import { useRef } from "react";
import { useEyeGaze } from "../hooks/useEyeGaze";

export type AvatarMood = "idle" | "listening" | "thinking" | "speaking" | "error";

type Props = {
  mood?: AvatarMood;
  size?: "sm" | "lg";
  className?: string;
};

export function CompanionAvatar({ mood = "idle", size = "lg", className = "" }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Gaze follows the pointer in float and in the open companion panel.
  useEyeGaze(rootRef, { mood, enabled: true });

  return (
    <div
      ref={rootRef}
      className={`avatar size-${size} mood-${mood} ${className}`.trim()}
      role="img"
      aria-label={`Companion ${mood}`}
    >
      <div className="avatar-aura" />
      <div className="avatar-bob">
        <div className="avatar-body">
          <div className="avatar-shine" />
          <div className="avatar-face">
            <div className="avatar-eye left" data-eye>
              <span className="avatar-lid" />
              <span className="avatar-pupil">
                <span className="avatar-glint" />
              </span>
            </div>
            <div className="avatar-eye right" data-eye>
              <span className="avatar-lid" />
              <span className="avatar-pupil">
                <span className="avatar-glint" />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function moodFromAgent(args: {
  listening: boolean;
  busy: boolean;
  agentState: string;
}): AvatarMood {
  if (args.listening) return "listening";
  if (args.agentState === "error") return "error";
  if (args.agentState === "speaking") return "speaking";
  if (args.busy || args.agentState === "thinking" || args.agentState === "tool_calling") {
    return "thinking";
  }
  return "idle";
}
