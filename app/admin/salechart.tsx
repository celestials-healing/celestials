"use client";

import React, { useState, useEffect } from "react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  ChartBarIcon,
  InformationCircleIcon,
} from "@heroicons/react/24/outline";
import type { MonthlyRevenuePoint } from "@/lib/admin-analytics-shared";

interface SalesAreaChartProps {
  data?: MonthlyRevenuePoint[];
}

function formatYAxisTick(value: number): string {
  if (value === 0) return "0";
  if (value >= 1000) {
    const k = value / 1000;
    return Number.isInteger(k) ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(value);
}

const SalesAreaChart: React.FC<SalesAreaChartProps> = ({ data = [] }) => {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const checkIfMobile = () => {
      setIsMobile(window.innerWidth < 640);
    };

    checkIfMobile();
    window.addEventListener("resize", checkIfMobile);

    return () => window.removeEventListener("resize", checkIfMobile);
  }, []);

  const hasRevenue = data.some((point) => point.revenue > 0);

  return (
    <div className="w-full overflow-hidden rounded-xl border border-[#4a1a11]/15 bg-white shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
      <div className="flex flex-col gap-2 px-5 pt-4 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#541b0c] text-white">
            <ChartBarIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <h3 className="text-base font-bold text-[#2c2c2c]">
            Sales Overview
          </h3>
          <span className="text-xs text-[#494949] sm:text-sm">
            Monthly Revenue (INR)
          </span>
        </div>

        <div className="hidden items-center gap-2 text-xs font-medium text-[#2c2c2c] sm:flex">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#541b0c]" />
          <span>Successful Revenue (₹)</span>
        </div>
      </div>

      {!hasRevenue && (
        <div className="mx-5 mb-3 flex items-center gap-2.5 rounded-lg border border-[#f6cf92]/60 bg-[#fdf3e3] px-3.5 py-2 text-xs text-[#2c2c2c]">
          <InformationCircleIcon
            className="h-4 w-4 shrink-0 text-[#2c2c2c]"
            aria-hidden="true"
          />
          <span>No successful payments recorded yet for this period.</span>
        </div>
      )}

      <div className="px-2 pt-1 pb-4 sm:px-5">
        <div className="h-56 w-full sm:h-64 md:h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{
                top: 10,
                right: isMobile ? 10 : 20,
                left: isMobile ? -8 : 0,
                bottom: isMobile ? 8 : 12,
              }}
            >
              <defs>
                <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#541b0c" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#541b0c" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid
                vertical={false}
                strokeDasharray="3 3"
                stroke="#e5dccf"
              />
              <XAxis
                dataKey="label"
                axisLine={{ stroke: "#d6cab8" }}
                tickLine={false}
                tick={{ fontSize: isMobile ? 10 : 12, fill: "#494949" }}
                padding={{ left: isMobile ? 10 : 16, right: isMobile ? 10 : 16 }}
                interval={isMobile ? "preserveStartEnd" : 0}
              />
              <YAxis
                width={isMobile ? 36 : 46}
                axisLine={{ stroke: "#d6cab8" }}
                tickLine={false}
                tick={{ fontSize: isMobile ? 10 : 11, fill: "#494949" }}
                tickFormatter={formatYAxisTick}
                domain={hasRevenue ? [0, "auto"] : [0, 100000]}
                ticks={hasRevenue ? undefined : [0, 25000, 50000, 75000, 100000]}
              />
              <Tooltip
                formatter={(value) => [
                  `₹${Number(value ?? 0).toLocaleString("en-IN")}`,
                  "Revenue",
                ]}
                contentStyle={{
                  backgroundColor: "#ffffff",
                  border: "1px solid rgba(74, 26, 17, 0.2)",
                  borderRadius: "8px",
                  boxShadow: "0 2px 6px rgba(74, 26, 17, 0.08)",
                  fontSize: isMobile ? "11px" : "12px",
                  padding: isMobile ? "6px 10px" : "8px 12px",
                }}
                itemStyle={{ color: "#541b0c" }}
                cursor={{ stroke: "#541b0c", strokeDasharray: "3 3", strokeOpacity: 0.35 }}
                wrapperStyle={{ zIndex: 30 }}
              />
              <Area
                type="monotone"
                dataKey="revenue"
                stroke="#541b0c"
                fillOpacity={1}
                fill="url(#colorSales)"
                strokeWidth={isMobile ? 1.5 : 2}
                activeDot={{ r: isMobile ? 4 : 5, fill: "#541b0c" }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Mobile legend */}
        <div className="flex justify-center pt-1 pb-1 sm:hidden">
          <div className="flex items-center gap-1.5 text-xs text-[#2c2c2c]">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#541b0c]" />
            <span>Successful Revenue (₹)</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SalesAreaChart;
