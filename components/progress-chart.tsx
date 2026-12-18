"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber } from "@/lib/utils";

export interface ProgressChartDatum {
  id: string;
  label: string;
  value: number | null;
  detail?: string;
}

interface TooltipPayloadItem {
  value?: number | string | null;
  payload?: { label?: string; detail?: string };
}

function ChartTooltip({
  active,
  payload,
  unit,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  unit: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const value = typeof item.value === "number" ? item.value : Number(item.value);
  if (!Number.isFinite(value)) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="font-semibold text-ink">{item.payload?.label}</p>
      {item.payload?.detail ? <p className="mt-0.5 text-muted">{item.payload.detail}</p> : null}
      <p className="mt-1 font-mono font-bold text-accent">
        {formatNumber(value, 1)} {unit}
      </p>
    </div>
  );
}

export function ProgressChart({
  kind,
  data,
  unit,
  ariaLabel,
  seriesName,
}: {
  kind: "line" | "bar";
  data: ProgressChartDatum[];
  unit: string;
  ariaLabel: string;
  seriesName: string;
}) {
  const hasValue = data.some((datum) => datum.value !== null);
  if (!hasValue) {
    return (
      <div className="grid h-56 place-items-center rounded-lg border border-dashed border-line bg-bg px-4 text-center text-sm text-muted">
        Not enough recorded values to draw this chart yet.
      </div>
    );
  }

  return (
    <div role="img" aria-label={ariaLabel} className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        {kind === "line" ? (
          <LineChart data={data} margin={{ top: 10, right: 12, bottom: 4, left: -8 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              tickMargin={6}
              axisLine={{ stroke: "var(--line)" }}
              minTickGap={24}
            />
            <YAxis
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={52}
              domain={["auto", "auto"]}
              tickFormatter={(value: number) => formatNumber(value, 0)}
            />
            <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ stroke: "var(--line-strong)" }} />
            <Line
              type="monotone"
              dataKey="value"
              name={seriesName}
              stroke="var(--accent)"
              strokeWidth={2.4}
              dot={{ r: 3, fill: "var(--accent)", strokeWidth: 0 }}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 10, right: 12, bottom: 4, left: -8 }}>
            <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              tickMargin={6}
              axisLine={{ stroke: "var(--line)" }}
              minTickGap={24}
            />
            <YAxis
              tick={{ fill: "var(--muted)", fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              width={58}
              tickFormatter={(value: number) => formatNumber(value, 0)}
            />
            <Tooltip content={<ChartTooltip unit={unit} />} cursor={{ fill: "var(--accent-soft)" }} />
            <Bar
              dataKey="value"
              name={seriesName}
              fill="var(--accent)"
              radius={[4, 4, 0, 0]}
              maxBarSize={42}
              isAnimationActive={false}
            />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
