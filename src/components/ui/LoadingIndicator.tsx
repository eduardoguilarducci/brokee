type Props = {
  label?: string;
};

export function LoadingIndicator({ label = "Loading" }: Props) {
  return (
    <span className="wi-spinner" role="status" aria-label={label} />
  );
}
