// The form of a plot the user makes: what kind of plot and which values it draws. Its name is made from them.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BarChart3, LineChart, ScatterChart, X } from "lucide-react";

import {
  type CustomPlot, type CustomPlotKind, type MetricKey, MAX_TIME_SERIES, METRICS, customPlotTitle, isValidCustomPlot,
  metricOf,
} from "./custom-plots";

const KINDS: Array<{ kind: CustomPlotKind; label: string; detail: string; icon: typeof LineChart }> = [
  { kind: "time", label: "Over the session", detail: "Values of each micrograph as it arrives", icon: LineChart },
  { kind: "scatter", label: "One value against another", detail: "One point per micrograph", icon: ScatterChart },
  { kind: "histogram", label: "Distribution", detail: "How many micrographs have each value", icon: BarChart3 },
];

function unitText(key: MetricKey): string {
  const { unit } = metricOf(key);
  return unit ? ` (${unit})` : "";
}

function MetricSelect({ label, value, onChange, exclude }: {
  label: string; value: MetricKey; onChange: (key: MetricKey) => void; exclude?: MetricKey;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-[15px] text-app-text">
      <span>{label}</span>
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as MetricKey)}
              className="w-56 rounded-lg border border-app-border bg-app-surface-2 px-2 py-1 text-[15px] text-app-text">
        {METRICS.filter((metric) => metric.key !== exclude).map((metric) => (
          <option key={metric.key} value={metric.key}>{metric.label}{unitText(metric.key)}</option>
        ))}
      </select>
    </label>
  );
}

export default function CustomPlotDialog({ plot, onSave, onCancel, container }: {
  /** The plot edited; none to make a new one. */
  plot?: CustomPlot;
  onSave: (plot: Pick<CustomPlot, "kind" | "metrics">) => void;
  onCancel: () => void;
  /** Where the dialog goes: the body of the window the monitor is in. */
  container?: HTMLElement;
}) {
  const [kind, setKind] = useState<CustomPlotKind>(plot?.kind ?? "time");
  // What each kind draws is kept while switching between them
  const [series, setSeries] = useState<MetricKey[]>(plot?.kind === "time" ? plot.metrics : ["resolution"]);
  const [axes, setAxes] = useState<[MetricKey, MetricKey]>(
    plot?.kind === "scatter" ? [plot.metrics[0], plot.metrics[1]] : ["defocusU", "resolution"]);
  const [single, setSingle] = useState<MetricKey>(plot?.kind === "histogram" ? plot.metrics[0] : "totalDrift");
  const metrics = kind === "time" ? series : kind === "scatter" ? axes : [single];
  const draft = { kind, metrics };
  const valid = isValidCustomPlot(draft);
  const seriesUnit = series.length ? metricOf(series[0]).unit : null;

  useEffect(() => {
    const view = container?.ownerDocument.defaultView ?? window;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    view.addEventListener("keydown", onKey);
    return () => view.removeEventListener("keydown", onKey);
  }, [onCancel, container]);

  const toggleSeries = (key: MetricKey, checked: boolean) =>
    setSeries((current) => (checked ? [...current, key] : current.filter((item) => item !== key)));

  return createPortal(
    <div className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/30 p-4" onMouseDown={onCancel}>
      <div role="dialog" aria-label={plot ? "Edit plot" : "Add a plot"}
           className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border border-app-border bg-app-surface shadow-xl"
           onMouseDown={(event) => event.stopPropagation()}>
        <div className="flex items-center gap-3 rounded-t-2xl px-4 py-3" style={{ backgroundColor: "#333d49", color: "white" }}>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
            <LineChart className="h-5 w-5 text-sky-200" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold leading-6">{plot ? "Edit plot" : "Add a plot"}</h2>
            <p className="text-sm text-white/75">Choose what to draw; the plot is named after it.</p>
          </div>
          <button type="button" aria-label="Close" className="rounded-md p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
                  onClick={onCancel}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 py-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-[15px] font-semibold text-app-text">Kind of plot</legend>
            {KINDS.map(({ kind: option, label, detail, icon: Icon }) => (
              <label key={option}
                     className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${kind === option
                       ? "border-app-accent bg-app-accent-soft" : "border-app-border hover:bg-app-hover"}`}>
                <input type="radio" name="custom-plot-kind" value={option} checked={kind === option}
                       onChange={() => setKind(option)} className="accent-app-accent" />
                <Icon className="h-5 w-5 shrink-0 text-app-subtle" />
                <span className="flex flex-col">
                  <span className="text-[15px] text-app-text">{label}</span>
                  <span className="text-[13.5px] text-app-muted">{detail}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="flex flex-col gap-2 rounded-xl border border-app-border p-3">
            {kind === "time" ? (
              <fieldset className="flex flex-col gap-0.5">
                <legend className="mb-1 text-[15px] font-semibold text-app-text">Values</legend>
                <p className="mb-1 text-[13.5px] text-app-muted">
                  Up to {MAX_TIME_SERIES} values with the same unit, so they share the vertical axis.
                </p>
                {METRICS.map((metric) => {
                  const checked = series.includes(metric.key);
                  const disabled = !checked && (series.length >= MAX_TIME_SERIES
                    || (seriesUnit !== null && metric.unit !== seriesUnit));
                  return (
                    <label key={metric.key}
                           className={`flex items-center gap-2 rounded px-2 py-1 text-[15px] ${disabled
                             ? "cursor-not-allowed text-app-subtle" : "cursor-pointer text-app-text hover:bg-app-hover"}`}>
                      <input type="checkbox" checked={checked} disabled={disabled}
                             onChange={(event) => toggleSeries(metric.key, event.target.checked)}
                             className="accent-app-accent" />
                      {metric.label}<span className="text-app-subtle">{unitText(metric.key)}</span>
                    </label>
                  );
                })}
              </fieldset>
            ) : kind === "scatter" ? (
              <>
                <MetricSelect label="Horizontal axis" value={axes[0]} exclude={axes[1]}
                              onChange={(key) => setAxes([key, axes[1]])} />
                <MetricSelect label="Vertical axis" value={axes[1]} exclude={axes[0]}
                              onChange={(key) => setAxes([axes[0], key])} />
              </>
            ) : (
              <MetricSelect label="Value" value={single} onChange={setSingle} />
            )}
          </div>

          <p className="text-[15px] text-app-text" aria-live="polite">
            <span className="text-app-muted">Name: </span>
            <span className="font-semibold" data-testid="custom-plot-name">
              {valid ? customPlotTitle(draft) : "Choose at least one value"}
            </span>
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-app-border px-4 py-3">
          <button type="button" onClick={onCancel}
                  className="rounded-lg border border-app-border px-3 py-1.5 text-[15px] text-app-text hover:bg-app-hover">
            Cancel
          </button>
          <button type="button" disabled={!valid} onClick={() => onSave(draft)}
                  className="rounded-lg bg-app-accent px-3 py-1.5 text-[15px] font-medium text-white hover:opacity-90 disabled:opacity-50">
            {plot ? "Save" : "Add plot"}
          </button>
        </div>
      </div>
    </div>,
    container ?? document.body,
  );
}
