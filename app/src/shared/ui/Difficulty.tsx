export function Difficulty({ value }: { value: number }) {
  return (
    <span className="difficulty" aria-label={`難易度 ${value}`} title={`難易度 ${value}（1〜5）`}>
      {"★".repeat(value)}
      <span className="difficulty-rest">{"★".repeat(Math.max(0, 5 - value))}</span>
    </span>
  );
}
