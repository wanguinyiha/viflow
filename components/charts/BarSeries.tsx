"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartTooltip from "./ChartTooltip";

export default function BarSeries({
  data,
  dataKey = "value",
  name = "Visits",
  color,
  height = 240,
  labelKey = "label",
}: {
  data: Record<string, string | number>[];
  dataKey?: string;
  name?: string;
  color?: string;
  height?: number;
  labelKey?: string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey={labelKey} axisLine={false} tickLine={false} dy={8} minTickGap={16} />
        <YAxis axisLine={false} tickLine={false} allowDecimals={false} width={44} />
        <Tooltip
          content={<ChartTooltip />}
          cursor={{ fill: "var(--c-surface)", opacity: 0.7 }}
        />
        <Bar
          dataKey={dataKey}
          name={name}
          fill={color ?? "var(--c-accent)"}
          radius={[4, 4, 0, 0]}
          maxBarSize={44}
          animationDuration={750}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
