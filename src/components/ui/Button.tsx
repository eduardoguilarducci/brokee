import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "default" | "primary" | "danger" | "mic";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  active?: boolean;
  children: ReactNode;
};

export function Button({
  variant = "default",
  active = false,
  className = "",
  children,
  ...rest
}: Props) {
  const classes = ["btn"];
  if (variant === "primary") classes.push("primary");
  if (variant === "danger") classes.push("danger");
  if (variant === "mic") {
    classes.push("mic");
    if (active) classes.push("active");
  }
  if (className) classes.push(className);

  const { type = "button", ...buttonProps } = rest;
  return (
    <button type={type} className={classes.join(" ")} {...buttonProps}>
      {children}
    </button>
  );
}
