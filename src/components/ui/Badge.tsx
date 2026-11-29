import type { ReactNode } from "react";

export type BadgeTone = "default" | "success" | "danger" | "info";

type Props = {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
};

export function Badge({ tone = "default", children, className = "" }: Props) {
  const toneClass =
    tone === "default" ? "" : tone === "success" ? "success" : tone === "danger" ? "danger" : "info";
  return <span className={["pill", toneClass, className].filter(Boolean).join(" ")}>{children}</span>;
}
