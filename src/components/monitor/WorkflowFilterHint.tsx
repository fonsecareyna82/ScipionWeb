// Under the sliders of a plot: a running filter of the workflow judges one of its thresholds with another value.
import { Filter } from "lucide-react";

import type {
  MonitorWorkflowFilter,
  StreamingMonitorThresholdName,
  StreamingMonitorThresholds,
} from "@/services/ProjectService";
import { formatLimit, THRESHOLD_LABELS } from "./streaming-monitor-data";
import { filterHints } from "./workflow-filters";

function shown(name: StreamingMonitorThresholdName, value: number | null): string {
  return value === null ? "no limit" : formatLimit(name, value);
}

export default function WorkflowFilterHint({ names, filters, thresholds, onOpen }: {
  names: StreamingMonitorThresholdName[];
  filters: MonitorWorkflowFilter[] | null;
  thresholds: StreamingMonitorThresholds | null;
  onOpen: () => void;
}) {
  if (!filters || !thresholds || !names.length) return null;
  const hints = filterHints(filters, thresholds, names);
  if (!hints.length) return null;
  return (
    <div className="mx-1 mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[13.5px] text-app-text"
         role="status" aria-label="Workflow filter with other limits">
      <Filter className="h-4 w-4 shrink-0 text-amber-500" aria-hidden />
      <span className="min-w-0 flex-1">
        {hints.map(({ filter, rows }) => (
          <span key={filter.protocolId} className="block">
            “{filter.label}” judges with {rows.map((row) => `${THRESHOLD_LABELS[row.name].toLowerCase()} ${shown(row.name, row.now)}`).join(", ")};
            {" "}the monitor now says {rows.map((row) => shown(row.name, row.after)).join(", ")}.
          </span>
        ))}
      </span>
      <button type="button" onClick={onOpen}
              className="shrink-0 rounded-md border border-amber-500/60 px-2.5 py-1 text-[13.5px] font-medium hover:bg-amber-500/20">
        Apply to the workflow
      </button>
    </div>
  );
}
