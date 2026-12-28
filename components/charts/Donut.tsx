"use client";

import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import ChartTooltip from "./ChartTooltip";

const COLORS = [
  "var(--c-accent)",
  "var(--c-success)",
  "#F59E0B",
  "var(--c-text-soft)",
  "#8B5CF6",
  "#06B6D4",
];

export interface DonutSlice {
  name: string;
  value: number;
}

export default function Donut({
  data,
  height = 240,
  centerLabel,
  centerValue,
}: {
  data: DonutSlice[];
  height?: number;
  centerLabel?: string;
  centerValue?: string;
}) {
  const total = data.reduce((sum, d) => sum + d.value, 0);

  return (
    <div className="relative">
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="62%"
            outerRadius="90%"
            paddingAngle={3}
            stroke="none"
            animationDuration={750}
          >
            {data.map((_, i) => (
              <Cell key={i} fill={COLORS[i % COLORS.length]} />
            ))}
          </Pie>
          <Tooltip content={<ChartTooltip />} />
          <Legend
            verticalAlign="bottom"
            iconType="circle"
            iconSize={8}
            formatter={(value) => <span style={{ color: "var(--c-text-soft)", fontSize: 12 }}>{value}</span>}
          />
        </PieChart>
      </ResponsiveContainer>
      {centerLabel && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pb-8">
          <p className="font-mono text-2xl text-ink">{centerValue ?? total}</p>
          <p className="text-xs text-ink/50">{centerLabel}</p>
        </div>
      )}
    </div>
  );
}
