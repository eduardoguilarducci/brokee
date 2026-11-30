type Props = {
  active: boolean;
  label?: string;
};

export function ListeningBar({ active, label = "Listening…" }: Props) {
  if (!active) return null;

  return (
    <div className="listening-bar no-drag" role="status" aria-live="polite">
      <span className="listening-bar-label">{label}</span>
      <div className="listening-waveform" aria-hidden>
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
