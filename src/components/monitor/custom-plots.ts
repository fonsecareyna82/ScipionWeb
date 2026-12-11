// Plots the user makes in the single particle monitor: what each one draws, its name (always made from what it
// draws) and where they are kept (per account, in this browser, like the sections shown).
import { useCallback, useEffect, useState } from "react";

import type { StreamingMonitorPoint, StreamingMonitorThresholdName } from "@/services/ProjectService";
import { monitorViewStorageKey, VIEW_STORAGE_KEY } from "./monitor-view-preferences";

/** "time": values as the micrographs arrive; "scatter": one value against another; "histogram": how many
 *  micrographs have each value. */
export type CustomPlotKind = "time" | "scatter" | "histogram";

export type MetricKey =
  | "defocusU" | "defocusV" | "astigmatism" | "resolution" | "fitQuality" | "phaseShift"
  | "totalDrift" | "maxFrameShift" | "particles";

/** time: 1 to MAX_TIME_SERIES values of one unit; scatter: [horizontal, vertical]; histogram: [value]. */
export type CustomPlot = { id: string; kind: CustomPlotKind; metrics: MetricKey[]; hidden?: boolean };

export type Metric = {
  key: MetricKey;
  label: string;
  unit: string;
  value: (point: StreamingMonitorPoint) => number | undefined;
  /** The thresholds of this value: drawn as lines, and the points past them in red. */
  limits: StreamingMonitorThresholdName[];
  /** Values measuring the same thing (defocus U and V): drawn against each other on one scale. */
  scale?: string;
};

// In the order the data goes through the processing: the movies' drift, the CTF, the picking
export const METRICS: Metric[] = [
  { key: "totalDrift", label: "Total drift", unit: "Å", value: (point) => point.totalDrift, limits: ["maxTotalDrift"] },
  { key: "maxFrameShift", label: "Largest frame shift", unit: "Å", value: (point) => point.maxFrameShift,
    limits: ["maxFrameShift"] },
  { key: "defocusU", label: "Defocus U", unit: "Å", value: (point) => point.defocusU,
    limits: ["minDefocus", "maxDefocus"], scale: "defocus" },
  { key: "defocusV", label: "Defocus V", unit: "Å", value: (point) => point.defocusV,
    limits: ["minDefocus", "maxDefocus"], scale: "defocus" },
  { key: "astigmatism", label: "Astigmatism", unit: "Å",
    value: (point) => (point.astigmatism === undefined ? undefined : Math.abs(point.astigmatism)),
    limits: ["maxAstigmatism"] },
  { key: "resolution", label: "CTF resolution", unit: "Å", value: (point) => point.resolution,
    limits: ["maxResolution"] },
  { key: "fitQuality", label: "CTF fit quality", unit: "", value: (point) => point.fitQuality, limits: [] },
  { key: "phaseShift", label: "Phase shift", unit: "°", value: (point) => point.phaseShift, limits: [] },
  { key: "particles", label: "Particles", unit: "particles", value: (point) => point.particles,
    limits: ["minParticles"] },
];

const METRICS_BY_KEY = new Map(METRICS.map((metric) => [metric.key, metric]));

export const MAX_TIME_SERIES = 3;

export function metricOf(key: MetricKey): Metric {
  return METRICS_BY_KEY.get(key)!;
}

/** The thresholds of the values a plot draws, each once. */
export function customPlotLimits(plot: CustomPlot): StreamingMonitorThresholdName[] {
  return [...new Set(plot.metrics.flatMap((key) => metricOf(key).limits))];
}

/** The name of a plot, made from what it draws. */
export function customPlotTitle(plot: Pick<CustomPlot, "kind" | "metrics">): string {
  const labels = plot.metrics.map((key) => metricOf(key).label);
  if (plot.kind === "scatter") return `${labels[1]} vs ${labels[0]}`;
  if (plot.kind === "histogram") return `${labels[0]} distribution`;
  return labels.length > 1 ? `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}` : labels[0];
}

/** A scatter of two values measuring the same thing (defocus U and V; not just the same unit, as the CTF
 *  resolution and the defocus): drawn on one scale, with the line where both are equal. */
export function sharesScale(plot: Pick<CustomPlot, "kind" | "metrics">): boolean {
  if (plot.kind !== "scatter" || plot.metrics.length !== 2) return false;
  const [first, second] = plot.metrics.map(metricOf);
  return first.scale !== undefined && first.scale === second.scale;
}

/** What a plot shows, for its help. */
export function customPlotHelp(plot: Pick<CustomPlot, "kind" | "metrics">): string {
  // "Total drift" reads "total drift" inside a sentence; "CTF resolution" keeps its capitals
  const labels = plot.metrics.map((key) => metricOf(key).label)
    .map((label) => (/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label));
  if (plot.kind === "scatter") {
    const intro = `Your plot: one point per micrograph, its ${labels[1]} against its ${labels[0]}.`;
    if (sharesScale(plot)) {
      return `${intro} Defocus U is always the larger one, so the points lie on the dotted line, where both are `
        + "equal, or just to one side of it: how far a point is from the line is that micrograph's astigmatism.";
    }
    return `${intro} Points that line up show that the two values go together.`;
  }
  if (plot.kind === "histogram") return `Your plot: how many micrographs have each ${labels[0]}.`;
  return `Your plot: the ${labels.join(" and ")} of each micrograph as it arrives.`;
}

export function isValidCustomPlot(plot: Pick<CustomPlot, "kind" | "metrics">): boolean {
  const { kind, metrics } = plot;
  if (!metrics.every((key) => METRICS_BY_KEY.has(key)) || new Set(metrics).size !== metrics.length) return false;
  if (kind === "scatter") return metrics.length === 2;
  if (kind === "histogram") return metrics.length === 1;
  if (kind === "time") {
    return metrics.length >= 1 && metrics.length <= MAX_TIME_SERIES
      && new Set(metrics.map((key) => metricOf(key).unit)).size === 1;
  }
  return false;
}

export const CUSTOM_PLOTS_STORAGE_KEY = "scipionweb.monitor.customPlots.v1";

export function readCustomPlots(key: string): CustomPlot[] {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? "null");
    const plots = Array.isArray(stored?.spa) ? stored.spa : [];
    return plots.filter((plot: any): plot is CustomPlot =>
      typeof plot?.id === "string" && ["time", "scatter", "histogram"].includes(plot?.kind)
      && Array.isArray(plot?.metrics) && isValidCustomPlot(plot))
      .map((plot: CustomPlot) => ({ id: plot.id, kind: plot.kind, metrics: [...plot.metrics],
                                    ...(plot.hidden ? { hidden: true } : {}) }));
  } catch {
    return [];
  }
}

function newPlotId(): string {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function useCustomPlots() {
  const [key] = useState(() => monitorViewStorageKey().replace(VIEW_STORAGE_KEY, CUSTOM_PLOTS_STORAGE_KEY));
  const [plots, setPlots] = useState(() => readCustomPlots(key));
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify({ spa: plots })); } catch {
      // The plots still work for this monitor without persistent storage.
    }
  }, [key, plots]);
  return {
    plots,
    /** Adds a plot, shown; returns its id. */
    add: useCallback((plot: Pick<CustomPlot, "kind" | "metrics">) => {
      const id = newPlotId();
      setPlots((previous) => [...previous, { id, kind: plot.kind, metrics: [...plot.metrics] }]);
      return id;
    }, []),
    update: useCallback((id: string, plot: Pick<CustomPlot, "kind" | "metrics">) => setPlots((previous) =>
      previous.map((item) => (item.id === id ? { ...item, kind: plot.kind, metrics: [...plot.metrics] } : item))), []),
    remove: useCallback((id: string) => setPlots((previous) => previous.filter((item) => item.id !== id)), []),
    setHidden: useCallback((id: string, hidden: boolean) => setPlots((previous) =>
      previous.map((item) => (item.id === id ? { ...item, hidden: hidden || undefined } : item))), []),
  };
}
