interface TooltipPayloadItem {
  name?: string | number;
  value?: number | string;
  color?: string;
}

export default function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string | number;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-strong rounded-card px-3 py-2 text-xs shadow-lg">
      {label !== undefined && <p className="font-mono text-ink/65">{label}</p>}
      {payload.map((p, i) => (
        <p key={i} className="mt-1 font-medium" style={{ color: p.color ?? "var(--c-accent)" }}>
          {p.name}: {typeof p.value === "number" ? p.value.toLocaleString() : p.value}
        </p>
      ))}
    </div>
  );
}
