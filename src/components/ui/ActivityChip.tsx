import type { ReactNode } from "react";

export type ActivityKind = "calling" | "browser" | "listening" | "thinking";

type Props = {
  kind: ActivityKind;
  label: string;
  onClick?: () => void;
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

export function ActivityChip({ kind, label, onClick }: Props) {
  const body = (
    <>
      <span className={`status-dot ${toneFor(kind)}`} aria-hidden />
      {label}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`activity-chip ${kind} is-action no-drag`}
        onClick={onClick}
        title={`Open ${label}`}
      >
        {body}
      </button>
    );
  }

  return (
    <span className={`activity-chip ${kind}`} role="status">
      {body}
    </span>
  );
}

type StackProps = {
  children: ReactNode;
};

export function ActivityStack({ children }: StackProps) {
  return <div className="activity-stack">{children}</div>;
}
