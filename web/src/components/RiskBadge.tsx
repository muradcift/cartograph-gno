import React from "react";
import type { RiskBadge as CoreRiskBadge } from "@cartograph/core";

export type DisplayRiskBadge = CoreRiskBadge | "EXTERNAL";

export const RISK_COLORS: Record<
  DisplayRiskBadge,
  { dot: string; label: string; shortLabel: string; text: string; hollow?: boolean }
> = {
  TREASURY_CRITICAL: {
    dot: "#EF4444",
    label: "TREASURY_CRITICAL",
    shortLabel: "CRITICAL",
    text: "#FCA5A5",
  },
  STATEFUL: {
    dot: "#F59E0B",
    label: "STATEFUL",
    shortLabel: "STATEFUL",
    text: "#FCD34D",
  },
  READ_ONLY: {
    dot: "#38BDF8",
    label: "READ_ONLY",
    shortLabel: "READ_ONLY",
    text: "#7DD3FC",
  },
  PURE: {
    dot: "#10B981",
    label: "PURE",
    shortLabel: "PURE",
    text: "#6EE7B7",
  },
  EXTERNAL: {
    dot: "#71717A",
    label: "EXTERNAL",
    shortLabel: "EXTERNAL",
    text: "#71717A",
    hollow: true,
  },
};

export function RiskBadge({
  badge,
  short = false,
}: {
  badge: DisplayRiskBadge;
  short?: boolean;
}) {
  const cfg = RISK_COLORS[badge];
  return (
    <span className={`risk-indicator ${badge}`}>
      <span
        className={`risk-dot ${cfg.hollow ? "hollow" : ""}`}
        style={cfg.hollow ? undefined : { backgroundColor: cfg.dot }}
        aria-hidden="true"
      />
      <span>{short ? cfg.shortLabel : cfg.label}</span>
    </span>
  );
}
