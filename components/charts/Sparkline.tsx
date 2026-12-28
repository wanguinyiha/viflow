export default function Sparkline({
  data,
  width = 96,
  height = 28,
  className = "",
}: {
  data: number[];
  width?: number;
  height?: number;
  className?: string;
}) {
  if (data.length < 2) return null;

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pad = 2;
  const stepX = (width - pad * 2) / (data.length - 1);
  const points = data
    .map((v, i) => `${(pad + i * stepX).toFixed(1)},${(height - pad - ((v - min) / range) * (height - pad * 2)).toFixed(1)}`)
    .join(" ");
  const last = data[data.length - 1];
  const lastX = pad + (data.length - 1) * stepX;
  const lastY = height - pad - ((last - min) / range) * (height - pad * 2);

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <polyline
        points={points}
        stroke="var(--c-accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        style={{ strokeDasharray: 400, animation: "fade-in 0.8s ease both" }}
      />
      <circle cx={lastX} cy={lastY} r="2.5" fill="var(--c-accent)" />
    </svg>
  );
}
