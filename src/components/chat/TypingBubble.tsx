type Props = {
  who?: string;
};

/** Lean three-dot “agent is working” bubble for chat strips. */
export function TypingBubble({ who = "BROKEE" }: Props) {
  return (
    <div
      className="bubble agent bubble-typing"
      role="status"
      aria-live="polite"
      aria-label={`${who} is typing`}
    >
      <div className="who">{who}</div>
      <span className="typing-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}
