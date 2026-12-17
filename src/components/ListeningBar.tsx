type Props = {
  active: boolean;
  label?: string;
};

/** Under the transcript, as in the Goal 1 prototype: four bars and what Amor hears. */
export function ListeningBar({ active, label = "Listening · both sides" }: Props) {
  return (
    <div className={`listen-bar no-drag${active ? " is-live" : ""}`} role="status" aria-live="polite">
      <span className="listen-bars" aria-hidden>
        <i />
        <i />
        <i />
        <i />
      </span>
      <span>{label}</span>
    </div>
  );
}
