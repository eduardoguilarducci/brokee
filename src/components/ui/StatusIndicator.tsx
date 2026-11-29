export type StatusTone = "ok" | "bad" | "warn" | "busy" | "idle";

type Props = {
  tone?: StatusTone;
  title?: string;
  label?: string;
};

export function StatusIndicator({ tone = "idle", title, label }: Props) {
  const className =
    tone === "idle" ? "status-dot" : `status-dot ${tone}`;
  return (
    <span
      className={className}
      title={title}
      role={label ? "status" : undefined}
      aria-label={label ?? title}
    />
  );
}
