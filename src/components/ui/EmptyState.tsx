import type { ReactNode } from "react";

type Props = {
  title: string;
  description?: string;
  action?: ReactNode;
};

export function EmptyState({ title, description, action }: Props) {
  return (
    <div className="wi-empty" role="status">
      <strong>{title}</strong>
      {description ? <p className="sub">{description}</p> : null}
      {action}
    </div>
  );
}
