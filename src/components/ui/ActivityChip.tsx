import type { ReactNode } from "react";

export type ActivityKind = "calling" | "browser" | "listening" | "thinking";

type Props = {
  kind: ActivityKind;
  label: string;
};

function toneFor(kind: ActivityKind): string {
  switch (kind) {
    case "calling":
      return "bad";
    case "browser":
    case "listening":
    case "thinking":
      return "busy";
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function ActivityChip({ kind, label }: Props) {
  return (
    <span className={`activity-chip ${kind}`} role="status">
      <span className={`status-dot ${toneFor(kind)}`} aria-hidden />
      {label}
    </span>
  );
}

type StackProps = {
  children: ReactNode;
};

export function ActivityStack({ children }: StackProps) {
  return <div className="activity-stack">{children}</div>;
}
