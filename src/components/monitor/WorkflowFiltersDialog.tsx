// Make the filters of the running workflow judge what comes from now on with the monitor's thresholds.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Filter, History, X } from "lucide-react";

import type { MonitorWorkflowFilter, StreamingMonitorThresholds } from "@/services/ProjectService";
import { formatLimit, THRESHOLD_LABELS } from "./streaming-monitor-data";
import { alertOnlyThresholds, filterChanges, filtersToUpdate } from "./workflow-filters";

type Props = {
  filters: MonitorWorkflowFilter[];
  thresholds: StreamingMonitorThresholds;
  /** Sends the thresholds to the running filters; gives back the filters as they are after it. */
  onApply: () => Promise<MonitorWorkflowFilter[]>;
  onClose: () => void;
  container?: HTMLElement;
};

function when(time: string): string {
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? time : date.toLocaleString();
}

export default function WorkflowFiltersDialog({ filters, thresholds, onApply, onClose, container }: Props) {
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<MonitorWorkflowFilter[] | null>(null);

  useEffect(() => {
    const view = container?.ownerDocument.defaultView ?? window;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    view.addEventListener("keydown", onKey);
    return () => view.removeEventListener("keydown", onKey);
  }, [onClose, container]);

  const running = filters.filter((filter) => filter.running);
  const stopped = filters.filter((filter) => !filter.running);
  const toUpdate = filtersToUpdate(filters, thresholds);
  const alertOnly = alertOnlyThresholds(filters);
  const history = filters.flatMap((filter) => filter.history.map((change) => ({ filter, change })))
    .sort((a, b) => b.change.requestedAt.localeCompare(a.change.requestedAt));

  const apply = async () => {
    setApplying(true);
    setError(null);
    try {
      const result = await onApply();
      setSent(result.filter((filter) => filter.result === "sent"));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The thresholds could not be applied to the workflow");
    } finally {
      setApplying(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/30 p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-label="Apply the thresholds to the workflow"
        className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl border border-app-border bg-app-surface shadow-xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-3 rounded-t-2xl px-4 py-3" style={{ backgroundColor: "#333d49", color: "white" }}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
            <Filter className="h-5 w-5 text-sky-200" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold leading-6">Apply the thresholds to the workflow</h2>
            <p className="text-sm text-white/75">What does not meet them stops going on to the next step.</p>
          </div>
          <button type="button" aria-label="Close" className="rounded-md p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
                  onClick={onClose}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-4 text-[15px] text-app-text">
          {sent ? (
            <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 dark:border-emerald-800 dark:bg-emerald-950/30">
              {sent.length
                ? `Sent to ${sent.map((filter) => filter.label).join(", ")}. Each one takes them on its next round, `
                  + "and judges with them what comes from then on."
                : "Nothing to send: the filters already judge with these thresholds."}
            </div>
          ) : null}

          {!filters.length ? (
            <p>
              This workflow has no step that rejects micrographs by these thresholds: they only raise alerts. To reject
              by them, add a CTF consensus or a movie max shift filter to the workflow.
            </p>
          ) : !sent ? (
            <p className="text-app-muted">
              From now on, the running filters below reject what does not meet the thresholds: it goes to their
              discarded output, where it can be looked at, and does not go on to the next step. What they already let
              through stays as it is.
            </p>
          ) : null}

          {running.map((filter) => {
            const rows = filterChanges(filter, thresholds);
            return (
              <div key={filter.protocolId} data-testid="workflow-filter" className="flex flex-col gap-2 rounded-xl border border-app-border p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{filter.label}</h3>
                  {filter.pending && filter.takesLimits !== false ? (
                    <span className="text-[13.5px] text-amber-700 dark:text-amber-300">Waiting for it to take the last change</span>
                  ) : null}
                </div>
                {filter.takesLimits === false ? (
                  <p className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-[13.5px] text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                    It started before it could take new limits while running: it takes them when it is continued
                    (Continue). Until then it judges with the ones it has.
                  </p>
                ) : null}
                <table className="w-full text-left">
                  <thead className="text-[13.5px] text-app-subtle">
                    <tr><th className="font-normal">Rejects</th><th className="w-28 text-right font-normal">Now</th>
                      <th className="w-28 text-right font-normal">With the monitor's</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.name} className={row.changed ? "font-semibold" : "text-app-muted"}>
                        <td>{THRESHOLD_LABELS[row.name]}</td>
                        <td className="text-right">{row.now === null ? "no limit" : formatLimit(row.name, row.now)}</td>
                        <td className={`text-right ${row.changed ? "text-app-accent" : ""}`}>
                          {row.after === null ? "no limit" : formatLimit(row.name, row.after)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {filter.otherCriteria.length ? (
                  <p className="text-[13.5px] text-app-muted">Also, on its own: {filter.otherCriteria.join("; ")}.</p>
                ) : null}
              </div>
            );
          })}

          {stopped.length ? (
            <div className="flex flex-col gap-1 text-[13.5px] text-app-muted">
              {stopped.map((filter) => (
                <p key={filter.protocolId}>
                  {filter.label} is not running, so it judges nothing new; change it in its own form if needed.
                </p>
              ))}
            </div>
          ) : null}

          {filters.length && alertOnly.length ? (
            <p className="text-[13.5px] text-app-muted">
              No filter applies these, so they only raise alerts: {alertOnly.map((name) => THRESHOLD_LABELS[name]).join(", ")}.
            </p>
          ) : null}

          {history.length ? (
            <details className="rounded-xl border border-app-border px-3 py-2">
              <summary className="flex cursor-pointer items-center gap-2 font-semibold">
                <History className="h-4 w-4 text-app-subtle" />Changes made from the monitor
              </summary>
              <ul className="mt-2 flex flex-col gap-1.5 text-[13.5px]" aria-label="Changes made from the monitor">
                {history.map(({ filter, change }) => {
                  const moved = filter.thresholds.filter((name) =>
                    (change.before[name] ?? null) !== (change.limits[name] ?? null));
                  return (
                    <li key={`${filter.protocolId}-${change.version}`}>
                      <span className="text-app-subtle">{when(change.requestedAt)} · {change.requestedBy} · {filter.label}: </span>
                      {moved.length ? moved.map((name) =>
                        `${THRESHOLD_LABELS[name]} ${change.before[name] == null ? "no limit" : formatLimit(name, change.before[name])}`
                        + ` → ${change.limits[name] == null ? "no limit" : formatLimit(name, change.limits[name])}`).join("; ")
                        : "the same limits"}
                    </li>
                  );
                })}
              </ul>
            </details>
          ) : null}

          {error ? (
            <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13.5px] text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
              {error}
            </div>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-app-border px-4 py-3">
          <button type="button" className="rounded-lg border border-app-border px-3 py-1.5 text-[15px] text-app-text hover:bg-app-hover"
                  onClick={onClose}>
            {sent || !toUpdate.length ? "Close" : "Not now"}
          </button>
          {!sent && toUpdate.length ? (
            <button type="button" disabled={applying}
                    className="rounded-lg bg-app-accent px-3 py-1.5 text-[15px] font-medium text-white disabled:opacity-60"
                    onClick={() => void apply()}>
              {applying ? "Applying…" : "Apply from now on"}
            </button>
          ) : null}
        </div>
      </div>
    </div>,
    container ?? document.body,
  );
}
