export function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "good" | "neutral" | "warn" | "bad";
}) {
  const colors: Record<string, { background: string; color: string }> = {
    good: { background: "#e6f4ea", color: "#137333" },
    neutral: { background: "#f1f3f4", color: "#3c4043" },
    warn: { background: "#fef7e0", color: "#b06000" },
    bad: { background: "#fce8e6", color: "#c5221f" },
  };

  const palette = colors[tone] ?? { background: "#f1f3f4", color: "#3c4043" };

  return (
    <span
      style={{
        background: palette.background,
        borderRadius: 999,
        color: palette.color,
        display: "inline-block",
        fontSize: "0.8rem",
        fontWeight: 600,
        padding: "0.15rem 0.55rem",
      }}
    >
      {label}
    </span>
  );
}
