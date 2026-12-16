import { useRef } from "react";
import type { BotAvatarShape } from "../state/openBotBots";
import { useEyeGaze } from "../hooks/useEyeGaze";

export type AvatarMood = "idle" | "listening" | "thinking" | "speaking" | "error";

type Props = {
  mood?: AvatarMood;
  size?: "sm" | "lg";
  /** Silhouette form — hub Amor heart; specialists use distinct funny shapes. */
  shape?: BotAvatarShape;
  className?: string;
};

export function CompanionAvatar({
  mood = "idle",
  size = "lg",
  shape = "heart",
  className = "",
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  // Gaze follows the pointer in float and in the open companion panel.
  useEyeGaze(rootRef, { mood, enabled: true });

  return (
    <div
      ref={rootRef}
      className={`avatar size-${size} mood-${mood} shape-${shape} ${className}`.trim()}
      role="img"
      aria-label={`Companion ${mood}`}
      data-shape={shape}
    >
      <div className="avatar-aura" />
      <div className="avatar-bob">
        <div className="avatar-body">
          {shape === "heart" ? (
            <div className="avatar-crystal" aria-hidden>
              <span className="avatar-facet avatar-facet-a" />
              <span className="avatar-facet avatar-facet-b" />
              <span className="avatar-facet avatar-facet-c" />
              <span className="avatar-facet avatar-facet-core" />
            </div>
          ) : null}
          <div className="avatar-shine" />
          <div className="avatar-face">
            {/* Grok-inspired: white tilted pills; gaze moves the eye, blink squashes the mark */}
            <div className="avatar-eye left" data-eye>
              <span className="avatar-eye-mark" />
            </div>
            <div className="avatar-eye right" data-eye>
              <span className="avatar-eye-mark" />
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
