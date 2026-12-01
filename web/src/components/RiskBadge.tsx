import React from "react";
import type { RiskBadge as CoreRiskBadge } from "@cartograph/core";

export type DisplayRiskBadge = CoreRiskBadge | "EXTERNAL";

export const RISK_COLORS: Record<
  DisplayRiskBadge,
  { stroke: string; fill: string; text: string; dot: string }
> = {
  TREASURY_CRITICAL: {
    stroke: "#f43f5e",
    fill: "#271019",
    text: "#fda4af",
    dot: "#f43f5e",
  },
  STATEFUL: {
    stroke: "#f59e0b",
    fill: "#241a0b",
    text: "#fcd34d",
    dot: "#f59e0b",
  },
  READ_ONLY: {
    stroke: "#06b6d4",
    fill: "#0a212d",
    text: "#67e8f9",
    dot: "#06b6d4",
  },
  PURE: {
    stroke: "#10b981",
    fill: "#0a231c",
    text: "#6ee7b7",
    dot: "#10b981",
  },
  EXTERNAL: {
    stroke: "#64748b",
    fill: "#131b2b",
    text: "#cbd5e1",
    dot: "#64748b",
  },
};

export function RiskBadge({ badge }: { badge: DisplayRiskBadge }) {
  return (
    <span className={`risk-badge ${badge}`}>
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          backgroundColor: RISK_COLORS[badge].dot,
          display: "inline-block",
        }}
      />
      {badge}
    </span>
  );
}
