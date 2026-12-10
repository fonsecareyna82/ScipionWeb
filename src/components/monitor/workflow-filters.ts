// What the filters of the workflow judge with, against the monitor's thresholds.
import type {
  MonitorWorkflowFilter,
  StreamingMonitorThresholdName,
  StreamingMonitorThresholds,
} from "@/services/ProjectService";

/** The thresholds of single particle that judge a micrograph (not the ones about the flow of the stream). */
export const ITEM_THRESHOLDS: StreamingMonitorThresholdName[] = [
  "maxDoseDifference", "maxFrameShift", "maxTotalDrift", "minDefocus", "maxDefocus", "maxAstigmatism",
  "maxResolution", "minParticles",
];

export type FilterChangeRow = {
  name: StreamingMonitorThresholdName;
  now: number | null;
  after: number | null;
  changed: boolean;
};

function same(a: number | null | undefined, b: number | null | undefined): boolean {
  if (a === null || a === undefined || b === null || b === undefined) {
    return (a === null || a === undefined) === (b === null || b === undefined);
  }
  return Math.abs(a - b) < 1e-9;
}

/** Each threshold the filter applies: what it judges with now and what it would with the monitor's. */
export function filterChanges(filter: MonitorWorkflowFilter, thresholds: StreamingMonitorThresholds): FilterChangeRow[] {
  return filter.thresholds.map((name) => {
    const now = filter.limits[name] ?? null;
    const after = thresholds[name] ?? null;
    return { name, now, after, changed: !same(now, after) };
  });
}

/** The running filters that would judge with other limits than the monitor's thresholds. */
export function filtersToUpdate(filters: MonitorWorkflowFilter[], thresholds: StreamingMonitorThresholds): MonitorWorkflowFilter[] {
  return filters.filter((filter) => filter.running && filterChanges(filter, thresholds).some((row) => row.changed));
}

/** The thresholds no running filter applies: they only raise alerts. */
export function alertOnlyThresholds(filters: MonitorWorkflowFilter[]): StreamingMonitorThresholdName[] {
  const applied = new Set(filters.filter((filter) => filter.running).flatMap((filter) => filter.thresholds));
  return ITEM_THRESHOLDS.filter((name) => !applied.has(name));
}

/** For the sliders of one plot: each running filter that judges one of those thresholds with another value. */
export function filterHints(filters: MonitorWorkflowFilter[], thresholds: StreamingMonitorThresholds,
                            names: StreamingMonitorThresholdName[]): { filter: MonitorWorkflowFilter; rows: FilterChangeRow[] }[] {
  return filters
    .filter((filter) => filter.running && filter.takesLimits !== false)
    .map((filter) => ({ filter, rows: filterChanges(filter, thresholds).filter((row) => row.changed && names.includes(row.name)) }))
    .filter((hint) => hint.rows.length > 0);
}
