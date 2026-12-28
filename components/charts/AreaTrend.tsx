"use client";

import { useId } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import ChartTooltip from "./ChartTooltip";

export interface TrendSeries {
  key: string;
  name: string;
  color?: string;
}

export default function AreaTrend({
  data,
  series,
  height = 260,
}: {
  data: Record<string, string | number>[];
  series: TrendSeries[];
  height?: number;
}) {
  const uid = useId().replace(/:/g, "");

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -14 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`grad-${uid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color ?? "var(--c-accent)"} stopOpacity={0.26} />
              <stop offset="100%" stopColor={s.color ?? "var(--c-accent)"} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" axisLine={false} tickLine={false} dy={8} minTickGap={24} />
        <YAxis axisLine={false} tickLine={false} allowDecimals={false} width={44} />
        <Tooltip
          content={<ChartTooltip />}
          cursor={{ stroke: "var(--c-line)" }}
        />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={s.color ?? "var(--c-accent)"}
            strokeWidth={2}
            fill={`url(#grad-${uid}-${s.key})`}
            activeDot={{ r: 4, strokeWidth: 0 }}
            animationDuration={750}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
