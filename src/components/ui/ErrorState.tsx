import type { ReactNode } from "react";

type Props = {
  title?: string;
  message: string;
  action?: ReactNode;
};

export function ErrorState({ title = "Something went wrong", message, action }: Props) {
  return (
    <div className="wi-error-state" role="alert">
      <strong>{title}</strong>
      <p className="sub">{message}</p>
      {action}
    </div>
  );
}
