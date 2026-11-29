import type { ButtonHTMLAttributes, ReactNode } from "react";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  active?: boolean;
  children: ReactNode;
};

export function IconButton({
  label,
  active = false,
  className = "",
  children,
  ...rest
}: Props) {
  const classes = ["icon-btn", active ? "on" : "", className].filter(Boolean).join(" ");
  return (
    <button type="button" className={classes} aria-label={label} title={rest.title ?? label} {...rest}>
      {children}
    </button>
  );
}
