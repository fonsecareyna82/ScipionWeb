// The tomography view of the streaming monitor: the stages of the stream, one row per tilt series with its
// tilts, CTF, alignment and tomogram, how the session goes, and the tilt series past a threshold. A tilt
// series opens its tilts by angle and the central slice of its tomogram.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Plot from "react-plotly.js";
import { Check, X } from "lucide-react";

import { useProjectService } from "@/ProjectServiceContext";
import IntegratedTomographyViewer from "@/components/analyze/integrated-tomography-viewer";
import FloatingWindow from "@/components/ui/floating-window/FloatingWindow";
import { APP_TOKENS } from "@/theme/tokens";
import type {
  Id,
  StreamingMonitorThresholdName,
  TomoMonitor,
  TomoMonitorTilt,
  TomoMonitorTiltSeries,
} from "@/services/ProjectService";
import QualitySummary from "./QualitySummary";
import TomographySummary from "./TomographySummary";
import { summarizeTomography } from "./tomo-overview-data";
import { chartXAxis, filterTimeRange, itemPositions, plotlyPointTime, readChartRelayout, recordedTime, resolveTimeRange,
  type ChartViewport, type ResolvedTimeRange, type TimeSelection } from "./monitor-time-range";
import { tomoQualitySummary } from "./quality-summary-data";
import type { SectionVisibility } from "./monitor-view-preferences";
import ThresholdSliders, { previewAlerts, type ThresholdChanges } from "./ThresholdSliders";
import { AcquisitionSelect, EmptyPlot, FollowSelect, type FollowOption, HelpHint, StageCard, StreamFlowStatus, plotBox, plotFrame } from "./monitor-parts";
import SortableCards from "./SortableCards";

const THUMBNAIL_SIZE = 96;
const SLICE_SIZE = 512;

const PIPELINE_HELP =
  "Each card is a step of the tomography stream: the movies of the tilts as they arrive, the tilt series made "
  + "from them, their CTF, the aligned ones, the tomograms and their particles. The number is how many tilt series "
  + "it has; \"waiting\" is how many the step before has and this one has not processed yet (for the tilt series, "
  + "movies still to motion correct).";

const TABLE_HELP =
  "One row per tilt series, newest first: its tilts (kept of all; an incomplete one is still arriving), tilt "
  + "range and dose, its CTF (mean defocus, worst resolution, tilts without a CTF), the residual of its fiducial "
  + "alignment, its tomogram and the particles picked on it. Values past a threshold are red. Click a row to see "
  + "its tilts by angle; its tomogram or its particles open it in the tomography viewer.";

const SESSION_HELP =
  "How the session goes, one point per tilt series at the time it was acquired: its mean defocus, the tilts it "
  + "kept, the residual of its alignment and, once picked, the particles of its tomogram. Red points go past a "
  + "threshold. A particles point opens its tomogram with the particles on it.";


type Props = {
  timeSelection?: TimeSelection;
  onTimeViewport?: (viewport: ChartViewport | "reset") => void;
  qualityWindowSize?: number;
  visibility?: SectionVisibility;
  /** The order the user dragged the session plots to. */
  cardOrder?: string[];
  onCardOrderChange?: (ids: string[]) => void;
  thresholdChanges?: ThresholdChanges;
  onThresholdChange?: (changes: ThresholdChanges) => void;
  savingThresholds?: boolean;
  projectId: Id;
  pollSeconds: number;
  /** Changes when the thresholds are saved: everything is read again. */
  reloadKey: number;
  dark: boolean;
  /** Whether the window the monitor is in is seen (it can be another browser window). */
  isSeen: () => boolean;
  onLoaded: (monitor: TomoMonitor) => void;
  /** A tilt series to open, asked from outside (e.g. an alert); ``at`` makes asking again open it again. */
  focus?: { tsId: string; at: number } | null;
};

function TomogramSlice({ projectId, setId, itemId, size }: { projectId: Id; setId: number; itemId: number; size: number }) {
  const svc = useProjectService();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!svc.fetchTomoMonitorSliceObjectUrl) return undefined;
    const controller = new AbortController();
    let revoke: (() => void) | null = null;
    setFailed(false);
    svc.fetchTomoMonitorSliceObjectUrl(projectId, setId, itemId, { size, signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) {
          result.revoke();
          return;
        }
        revoke = result.revoke;
        setUrl(result.url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      revoke?.();
    };
  }, [svc, projectId, setId, itemId, size]);

  if (url) return <img src={url} alt="Central slice of the tomogram" className="h-full w-full object-contain" />;
  return (
    <div className="flex h-full w-full items-center justify-center text-[12px] text-app-subtle"
         aria-label={failed ? "Tomogram not available" : "Tomogram loading"}>
      {failed ? "—" : "…"}
    </div>
  );
}

function Cell({ value, alerted }: { value: string; alerted: boolean }) {
  return (
    <td className={`px-2 py-1 text-right tabular-nums ${alerted ? "font-semibold text-app-danger" : "text-app-text"}`}>
      {value}
    </td>
  );
}

const number = (value: number | undefined, digits = 1, unit = "") =>
  value === undefined ? "—" : `${value.toFixed(digits)}${unit}`;

const PLOT_HEIGHT = 240;

function layoutFor(title: string, yTitle: string, dark: boolean, xTitle?: string, xType?: string,
                   showLegend = true) {
  const tokens = APP_TOKENS[dark ? "dark" : "light"];
  return {
    ...plotFrame(PLOT_HEIGHT, showLegend),
    title: { text: title, font: { size: 15, color: tokens.text }, x: 0.02 },
    paper_bgcolor: tokens.surface,
    plot_bgcolor: tokens.surface,
    font: { color: tokens.textMuted, size: 13 },
    hovermode: "closest",
    showlegend: showLegend,
    xaxis: { type: xType, title: xTitle ? { text: xTitle } : undefined, gridcolor: tokens.border, zeroline: false },
    yaxis: { title: { text: yTitle }, gridcolor: tokens.border, zeroline: false },
  };
}

function SessionPlot({ title, unit, rows, value, alerts, thresholds, dark, onPick, empty, byOrder = false, thresholdChanges = {}, onThresholdChange, savingThresholds, timeView, orderPositions, onTimeViewport }: {
  timeView: ResolvedTimeRange;
  orderPositions: Map<number, number>;
  onTimeViewport?: (viewport: ChartViewport | "reset") => void;
  thresholdChanges?: ThresholdChanges;
  onThresholdChange?: (changes: ThresholdChanges) => void;
  savingThresholds?: boolean;
  title: string; unit: string; rows: TomoMonitorTiltSeries[]; value: (row: TomoMonitorTiltSeries) => number | undefined;
  /** The thresholds that colour a point red; each one set is also drawn as a dashed line. */
  alerts: StreamingMonitorThresholdName[]; thresholds: TomoMonitor["thresholds"]; dark: boolean;
  onPick: (tsId: string) => void;
  /** Why there is nothing to draw, when no tilt series has a value. */
  empty: string;
  /** Nothing streams: the tilt series in their order, as their times would all fall together. */
  byOrder?: boolean;
}) {
  const tokens = APP_TOKENS[dark ? "dark" : "light"];
  const shownThresholds = { ...thresholds, ...thresholdChanges };
  const order = orderPositions;
  const shown = rows.filter((row) => (byOrder || recordedTime(row.time) !== null) && value(row) !== undefined);
  const data = [{
    type: "scatter",
    mode: "markers",
    name: title,
    x: shown.map((row) => (byOrder ? order.get(row.id) : plotlyPointTime(row.time))),
    y: shown.map(value),
    customdata: shown.map((row) => [row.tsId]),
    hovertemplate: `%{customdata[0]}<br>%{y:.1f} ${unit}<extra></extra>`,
    marker: { size: 7, color: shown.map((row) => (previewAlerts(row.alerts, thresholdChanges, {
      minDefocus: row.defocusU == null ? undefined : Math.min(row.defocusU, row.defocusV || row.defocusU),
      maxDefocus: row.defocusU == null ? undefined : Math.max(row.defocusU, row.defocusV || row.defocusU),
      minTilts: row.complete ? row.enabledTilts : undefined,
      maxResidual: row.residual,
    }).some((alert) => alerts.includes(alert))
      ? tokens.danger : tokens.accent)) },
  }];
  const shapes = alerts
    .map((name) => shownThresholds[name])
    .filter((limit): limit is number => limit !== null && limit !== undefined)
    .map((limit) => ({
      type: "line", xref: "paper", x0: 0, x1: 1, y0: limit, y1: limit,
      line: { color: tokens.danger, width: 1, dash: "dash" },
    }));
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-app-border bg-app-surface p-2" data-testid="tomo-session-plot"
         data-threshold-lines={shapes.map((shape) => shape.y0).join(",")}>
      <ThresholdSliders names={alerts} thresholds={shownThresholds} bounds={thresholds}
                        onChange={onThresholdChange} disabled={savingThresholds} />
      {shown.length === 0 ? <EmptyPlot title={title} text={empty} height={PLOT_HEIGHT} /> : (
      <Plot data={data} layout={{ uirevision: title, ...layoutFor(title, unit, dark, byOrder ? "Tilt series" : undefined,
                                          byOrder ? undefined : "date", false), shapes,
                                          xaxis: { ...layoutFor(title, unit, dark, byOrder ? "Tilt series" : undefined,
                                            byOrder ? undefined : "date", false).xaxis, ...chartXAxis(timeView) } }}
            config={{ displaylogo: false, responsive: true }} useResizeHandler style={plotBox(PLOT_HEIGHT)}
            onRelayout={(event: any) => {
              const viewport = readChartRelayout(event, timeView);
              if (viewport) onTimeViewport?.(viewport);
            }}
            onClick={(event: any) => {
              const tsId = event?.points?.[0]?.customdata?.[0];
              if (tsId != null) onPick(String(tsId));
            }} />
      )}
    </div>
  );
}

function TiltSeriesDetail({ projectId, row, tomograms, tilts, dark, onClose, onOpenTomogram }: {
  projectId: Id; row: TomoMonitorTiltSeries; tomograms: TomoMonitor["tomograms"]; tilts: TomoMonitorTilt[] | null;
  dark: boolean; onClose: () => void; onOpenTomogram: () => void;
}) {
  const tokens = APP_TOKENS[dark ? "dark" : "light"];
  const withAngle = (tilts ?? []).filter((tilt) => tilt.angle !== undefined);
  const series = (name: string, color: string, value: (tilt: TomoMonitorTilt) => number | undefined, axis = "y") => {
    const shown = withAngle.filter((tilt) => value(tilt) !== undefined);
    return {
      type: "scatter", mode: "lines+markers", name, yaxis: axis,
      x: shown.map((tilt) => tilt.angle), y: shown.map(value),
      marker: { size: 6, color: shown.map((tilt) => (tilt.enabled ? color : tokens.textDisabled)) },
      line: { color, width: 1 },
      hovertemplate: `%{x}°: %{y:.1f}<extra>${name}</extra>`,
    };
  };
  const ctfLayout = {
    ...layoutFor("CTF by tilt angle", "Defocus (Å)", dark, "Tilt angle (°)"),
    yaxis2: { title: { text: "Resolution (Å)" }, overlaying: "y", side: "right", zeroline: false },
  };
  const hasShifts = withAngle.some((tilt) => tilt.shiftX !== undefined);
  const hasResiduals = withAngle.some((tilt) => tilt.residual !== undefined);
  return (
    <section className="rounded-xl border border-app-border bg-app-surface p-3" aria-label={`Tilt series ${row.tsId}`}>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[15px] font-semibold text-app-text">{row.tsId}</span>
        <span className="text-[13px] text-app-subtle">Excluded tilts are grey.</span>
        <button type="button" onClick={onClose} aria-label="Close the tilt series"
                className="ml-auto rounded p-1 text-app-subtle hover:bg-app-hover hover:text-app-text">
          <X className="h-4 w-4" />
        </button>
      </div>
      {tilts === null ? <div className="text-[15px] text-app-muted">Reading its tilts…</div> : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <div className="min-w-0 overflow-hidden rounded-xl border border-app-border p-2" data-testid="tilt-plot">
            <Plot data={[series("Defocus U", tokens.accent, (t) => t.defocusU),
                         series("Defocus V", tokens.success, (t) => t.defocusV),
                         series("Resolution", tokens.warning, (t) => t.resolution, "y2")]}
                  layout={ctfLayout} config={{ displaylogo: false, responsive: true }} useResizeHandler
                  style={plotBox(PLOT_HEIGHT)} />
          </div>
          {hasShifts ? (
            <div className="min-w-0 overflow-hidden rounded-xl border border-app-border p-2" data-testid="tilt-plot">
              <Plot data={[series("Shift X", tokens.accent, (t) => t.shiftX), series("Shift Y", tokens.success, (t) => t.shiftY)]}
                    layout={layoutFor("Alignment shifts by tilt angle", "px", dark, "Tilt angle (°)")}
                    config={{ displaylogo: false, responsive: true }} useResizeHandler
                    style={plotBox(PLOT_HEIGHT)} />
            </div>
          ) : null}
          {hasResiduals ? (
            <div className="min-w-0 overflow-hidden rounded-xl border border-app-border p-2" data-testid="tilt-plot">
              <Plot data={[series("Residual", tokens.danger, (t) => t.residual)]}
                    layout={layoutFor("Fiducial residual by tilt angle", "px", dark, "Tilt angle (°)")}
                    config={{ displaylogo: false, responsive: true }} useResizeHandler
                    style={plotBox(PLOT_HEIGHT)} />
            </div>
          ) : null}
          {tomograms && row.tomogramId !== undefined ? (
            <div className="flex flex-col items-center gap-1 rounded-xl border border-app-border p-2">
              <span className="self-start text-[15px] text-app-text">Tomogram, central slice</span>
              <button type="button" onClick={onOpenTomogram} aria-label={`Open the tomogram of ${row.tsId}`}
                      title="Open in the tomography viewer"
                      className="aspect-square w-full max-w-[420px] overflow-hidden rounded bg-black">
                <TomogramSlice projectId={projectId} setId={tomograms.setId} itemId={row.tomogramId} size={SLICE_SIZE} />
              </button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

/** An output the tomography monitor can follow, for its list. */
function tomoOption(output: { setId: number; protocolId: string; label: string; outputName: string; status?: string }): FollowOption {
  return { value: output.setId, protocolId: output.protocolId, status: output.status, label: output.label,
           detail: output.outputName };
}

export default function TomoMonitorView({ projectId, pollSeconds, reloadKey, dark, isSeen, onLoaded, focus = null, thresholdChanges = {}, onThresholdChange, savingThresholds = false, visibility = {}, cardOrder = [], onCardOrderChange, qualityWindowSize = 20, timeSelection = { preset: "all", custom: null, revision: 0 }, onTimeViewport }: Props) {
  const svc = useProjectService();
  const [monitor, setMonitor] = useState<TomoMonitor | null>(null);
  const [error, setError] = useState<string | null>(null);
  // null lets the server choose the acquisition (the open one that received something last)
  const [acquisitionSetId, setAcquisitionSetId] = useState<number | null>(null);
  const [tsSetId, setTsSetId] = useState<number | null>(null);
  const [ctfSetId, setCtfSetId] = useState<number | null>(null);
  const [alignedSetId, setAlignedSetId] = useState<number | null>(null);
  const [tomogramsSetId, setTomogramsSetId] = useState<number | null>(null);
  const [pickingSetId, setPickingSetId] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tilts, setTilts] = useState<TomoMonitorTilt[] | null>(null);
  // An output open in the tomography viewer, on one tilt series: the picking (its particles) or the tomograms
  const [viewing, setViewing] = useState<{ tsId: string; kind: "particles" | "tomogram" } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const loadingRef = useRef(false);
  const reloadRequestedRef = useRef(false);
  useEffect(() => () => {
    reloadRequestedRef.current = false;
    requestRevisionRef.current += 1;
  }, []);
  const requestRevisionRef = useRef(0);
  const latestLoadRef = useRef<(force?: boolean) => Promise<void>>(async () => {});
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const load = useCallback(async (force = false) => {
    if (!svc.fetchTomoMonitor) return;
    if (loadingRef.current) {
      if (force) reloadRequestedRef.current = true;
      return;
    }
    const revision = requestRevisionRef.current;
    loadingRef.current = true;
    try {
      const answer = await svc.fetchTomoMonitor(projectId, {
        tsSetId, acquisitionSetId, ctfSetId, alignedSetId, tomogramsSetId, pickingSetId,
      });
      if (revision !== requestRevisionRef.current) return;
      setMonitor(answer);
      setError(null);
      onLoadedRef.current(answer);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The tomography monitor could not be read");
    } finally {
      loadingRef.current = false;
      if (reloadRequestedRef.current) {
        reloadRequestedRef.current = false;
        void latestLoadRef.current(true);
      }
    }
  }, [svc, projectId, tsSetId, acquisitionSetId, ctfSetId, alignedSetId, tomogramsSetId, pickingSetId]);
  latestLoadRef.current = load;

  useEffect(() => {
    requestRevisionRef.current += 1;
    void load(true);
  }, [load, reloadKey]);

  useEffect(() => {
    if (!pollSeconds) return undefined;
    const timer = window.setInterval(() => {
      if (isSeen()) void load();
    }, pollSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [load, pollSeconds, isSeen]);

  const allRows = useMemo(() => [...(monitor?.tiltSeries ?? [])].reverse(), [monitor]);
  const orderPositions = useMemo(() => itemPositions(allRows), [allRows]);
  const timeView = useMemo(() => resolveTimeRange(timeSelection, allRows, orderPositions,
    monitor?.streaming ?? true, monitor?.now ?? ""),
    [timeSelection.preset, timeSelection.custom, timeSelection.revision, allRows, orderPositions, monitor?.streaming, monitor?.now]);
  const rows = useMemo(() => filterTimeRange(allRows, timeView, orderPositions), [allRows, timeView, orderPositions]);
  const plotProps = { thresholdChanges, onThresholdChange: svc.saveStreamingMonitorThresholds ? onThresholdChange : undefined,
    savingThresholds, timeView, orderPositions, onTimeViewport };

  useEffect(() => {
    if (focus) setSelected(focus.tsId);
  }, [focus]);
  const selectedRow = allRows.find((row) => row.tsId === selected) ?? null;

  useEffect(() => {
    if (!selected || !svc.fetchTomoMonitorTiltSeries) return;
    let cancelled = false;
    setTilts(null);
    svc.fetchTomoMonitorTiltSeries(projectId, selected, { tsSetId })
      .then((detail) => {
        if (!cancelled) setTilts(detail.tilts);
      })
      .catch(() => {
        if (!cancelled) setTilts([]);
      });
    return () => {
      cancelled = true;
    };
    // The tilts are read again when the selected tilt series changes in the stream
  }, [svc, projectId, selected, tsSetId, selectedRow?.tilts, selectedRow?.aligned, selectedRow?.residual]);


  const quality = useMemo(() => monitor
    ? tomoQualitySummary(monitor.tiltSeries, { ...monitor.thresholds, ...thresholdChanges }, qualityWindowSize, visibility)
    : null, [monitor, thresholdChanges, qualityWindowSize, visibility]);

  const tomographyOverview = useMemo(() => monitor
    ? summarizeTomography(rows, { ...monitor.thresholds, ...thresholdChanges }, visibility)
    : null, [monitor, rows, thresholdChanges, visibility]);

  if (!monitor) {
    return error ? <div className="text-[15px] text-red-600 dark:text-red-400">{error}</div>
      : <div className="text-[15px] text-app-muted">Reading the tomography stream…</div>;
  }
  const past = (row: TomoMonitorTiltSeries, ...names: StreamingMonitorThresholdName[]) =>
    names.some((name) => row.alerts.includes(name));
  const picking = monitor.stages.find((stage) => stage.stage === "coordinates3d") ?? null;
  const sessionCount = (["defocus", "tilts", "residual", ...(picking ? ["particles"] : [])] as const)
    .filter((section) => visibility[section as keyof SectionVisibility] !== false).length;
  const hasStage = (name: string) => monitor.stages.some((stage) => stage.stage === name);
  // Why a session plot has nothing to draw: what the stream lacks for it
  const emptyDefocus = hasStage("ctftomo")
    ? "The CTF estimation has no defocus for these tilt series yet."
    : "No CTF estimation of these tilt series in the stream yet.";
  const emptyResidual = hasStage("aligned") || hasStage("tomograms")
    ? "No residual: only a fiducial alignment (IMOD) writes one; other aligners, such as AreTomo, do not."
    : "Nothing aligned yet.";
  // What the tomography viewer opens on: the picking, or the followed tomograms
  const viewed = viewing?.kind === "particles" && picking
    ? { protocolId: picking.protocolId, outputName: picking.outputName, label: picking.label,
        pointerClass: "SetOfCoordinates3D" }
    : viewing?.kind === "tomogram" && monitor.tomograms
      ? { protocolId: monitor.tomograms.protocolId, outputName: monitor.tomograms.outputName, label: "tomograms",
          pointerClass: "SetOfTomograms" }
      : null;

  const stageSetId = (stage: string) => monitor.stages.find((item) => item.stage === stage)?.setId;
  // A choice drops those after it: they are chosen again among what was made from the new one
  const resetAfter = (stage: "acquisition" | "tiltseries" | "aligned" | "tomograms") => {
    if (stage === "acquisition" || stage === "tiltseries") {
      setCtfSetId(null);
      setAlignedSetId(null);
    }
    if (stage !== "tomograms") setTomogramsSetId(null);
    setPickingSetId(null);
  };

  return (
    <div ref={rootRef} className="flex flex-col gap-4" data-testid="tomo-monitor">
      {error ? <div className="text-[15px] text-red-600 dark:text-red-400">{error}</div> : null}
      {/* What the monitor follows, in the order of the processing; each list holds only what was made from the
          choice before it, and a new choice there makes the ones after it be chosen again */}
      {monitor.tiltSeriesOutputs.length > 0 || monitor.acquisitions.length > 0 ? (
        <div className="flex flex-wrap justify-end gap-3">
          <AcquisitionSelect acquisitions={monitor.acquisitions} value={monitor.acquisitionSetId} minOptions={1}
                             onChange={(setId) => {
                               setSelected(null);
                               setTsSetId(null);
                               resetAfter("acquisition");
                               setAcquisitionSetId(setId);
                             }} />
          {monitor.tiltSeriesOutputs.length > 0 ? (
            <FollowSelect heading="Tilt series" ariaLabel="Tilt series to follow"
                          value={stageSetId("tiltseries")}
                          options={monitor.tiltSeriesOutputs.map(tomoOption)}
                          onChange={(setId) => {
                            setSelected(null);
                            resetAfter("tiltseries");
                            setTsSetId(setId);
                          }} />
          ) : null}
          {(monitor.ctfOutputs?.length ?? 0) > 0 ? (
            <FollowSelect heading="CTF" ariaLabel="Tomography CTF to follow" value={stageSetId("ctftomo")}
                          options={(monitor.ctfOutputs ?? []).map(tomoOption)}
                          onChange={(setId) => setCtfSetId(setId)} />
          ) : null}
          {(monitor.alignedOutputs?.length ?? 0) > 0 ? (
            <FollowSelect heading="Alignment" ariaLabel="Alignment to follow" value={stageSetId("aligned")}
                          options={(monitor.alignedOutputs ?? []).map(tomoOption)}
                          onChange={(setId) => {
                            resetAfter("aligned");
                            setAlignedSetId(setId);
                          }} />
          ) : null}
          {(monitor.tomogramsOutputs?.length ?? 0) > 0 ? (
            <FollowSelect heading="Tomograms" ariaLabel="Tomograms to follow" value={stageSetId("tomograms")}
                          options={(monitor.tomogramsOutputs ?? []).map(tomoOption)}
                          onChange={(setId) => {
                            resetAfter("tomograms");
                            setTomogramsSetId(setId);
                          }} />
          ) : null}
          {(monitor.pickingOutputs?.length ?? 0) > 0 ? (
            <FollowSelect heading="Picking" ariaLabel="3D picking to follow" value={stageSetId("coordinates3d")}
                          options={(monitor.pickingOutputs ?? []).map(tomoOption)}
                          onChange={(setId) => setPickingSetId(setId)} />
          ) : null}
        </div>
      ) : null}
      {quality && monitor.stages.length > 0 && visibility.summary !== false ? (
        <QualitySummary data={quality} unit="tilt series" />
      ) : null}
      {tomographyOverview && monitor.stages.length > 0 && visibility.tomoSummary !== false ? (
        <TomographySummary data={tomographyOverview} filtered={timeView.active} onOpenSeries={setSelected}
                           showAngles={visibility.angular !== false} />
      ) : null}
      {monitor.stages.length === 0 ? (
        <div className="rounded-xl border border-app-border bg-app-surface p-6 text-[15px] text-app-muted">
          This project has no tilt series to follow yet.
        </div>
      ) : visibility.pipeline !== false ? (
        <section aria-label="Tomography pipeline">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-app-subtle">
            Pipeline <HelpHint text={PIPELINE_HELP} />
          </div>
          <StreamFlowStatus flow={monitor.flow} />
          <div className="flex flex-wrap gap-3">
            {monitor.stages.map((stage) => <StageCard key={stage.setId} stage={stage} live={monitor.streaming} />)}
          </div>
        </section>
      ) : null}

      {timeView.active && allRows.length > 0 && rows.length === 0 && visibility.tomoSummary === false ? (
        <div role="status" className="rounded-xl border border-app-border bg-app-surface p-4 text-[15px] text-app-muted">
          No tilt series in the selected range.
        </div>
      ) : null}

      {rows.length && sessionCount > 0 ? (
        <section className={`grid grid-cols-1 gap-3 ${sessionCount > 2 ? "lg:grid-cols-3" : sessionCount === 2 ? "lg:grid-cols-2" : ""}`} aria-label="Session">
          <div className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-app-subtle col-span-full">
            Session <HelpHint text={SESSION_HELP} />
          </div>
          <SortableCards order={cardOrder} onReorder={(ids) => onCardOrderChange?.(ids)} cards={[
            // As the processing goes: the tilts kept, their CTF, their alignment, the particles
            ...(visibility.tilts !== false ? [{ id: "tilts", label: "Tilts kept", node: (
              <SessionPlot {...plotProps} title="Tilts kept" unit="tilts" rows={rows} value={(row) => row.enabledTilts}
                           alerts={["minTilts"]} thresholds={monitor.thresholds} empty="No tilt images in these tilt series yet." dark={dark} onPick={setSelected} byOrder={!monitor.streaming} />
            ) }] : []),
            ...(visibility.defocus !== false ? [{ id: "defocus", label: "Mean defocus", node: (
              <SessionPlot {...plotProps} title="Mean defocus" unit="Å" rows={rows} value={(row) => row.defocusU}
                           alerts={["minDefocus", "maxDefocus"]} thresholds={monitor.thresholds} empty={emptyDefocus} dark={dark} onPick={setSelected} byOrder={!monitor.streaming} />
            ) }] : []),
            ...(visibility.residual !== false ? [{ id: "residual", label: "Alignment residual", node: (
              <SessionPlot {...plotProps} title="Alignment residual" unit="px" rows={rows} value={(row) => row.residual}
                           alerts={["maxResidual"]} thresholds={monitor.thresholds} empty={emptyResidual} dark={dark} onPick={setSelected} byOrder={!monitor.streaming} />
            ) }] : []),
            ...(picking && visibility.particles !== false ? [{ id: "particles", label: "Particles per tomogram", node: (
              <SessionPlot {...plotProps} title="Particles per tomogram" unit="particles" rows={rows} value={(row) => row.particles}
                           alerts={[]} thresholds={monitor.thresholds} empty="No particles picked on these tomograms yet." dark={dark} onPick={(tsId) => setViewing({ tsId, kind: "particles" })} byOrder={!monitor.streaming} />
            ) }] : []),
          ]} />
        </section>
      ) : null}

      {selectedRow ? (
        <TiltSeriesDetail projectId={projectId} row={selectedRow} tomograms={monitor.tomograms} tilts={tilts}
                          dark={dark} onClose={() => setSelected(null)}
                          onOpenTomogram={() => setViewing({ tsId: selectedRow.tsId, kind: "tomogram" })} />
      ) : null}

      {rows.length && visibility.tiltSeries !== false ? (
        <section className="rounded-xl border border-app-border bg-app-surface p-3" aria-label="Tilt series">
          <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-app-subtle">
            Tilt series <HelpHint text={TABLE_HELP} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]" aria-label="Tilt series of the stream">
              <thead>
                <tr className="text-left text-[13px] uppercase tracking-wide text-app-subtle">
                  <th className="px-2 py-1">Tomogram</th>
                  <th className="px-2 py-1">Tilt series</th>
                  <th className="px-2 py-1 text-right">Tilts</th>
                  <th className="px-2 py-1 text-right">Range</th>
                  <th className="px-2 py-1 text-right">Dose</th>
                  <th className="px-2 py-1 text-right">Defocus U</th>
                  <th className="px-2 py-1 text-right">Astigmatism</th>
                  <th className="px-2 py-1 text-right">CTF resolution</th>
                  <th className="px-2 py-1 text-right">No CTF</th>
                  <th className="px-2 py-1 text-right">Residual</th>
                  <th className="px-2 py-1 text-center">Aligned</th>
                  {picking ? <th className="px-2 py-1 text-right">Particles</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-app-border">
                {rows.map((row) => (
                  <tr key={row.id} data-testid="tilt-series-row" onClick={() => setSelected(row.tsId)}
                      className={`cursor-pointer hover:bg-app-hover ${row.tsId === selected ? "bg-app-selected" : ""}`}>
                    <td className="px-2 py-1">
                      {monitor.tomograms && row.tomogramId !== undefined ? (
                        <button type="button" className="block h-12 w-12 overflow-hidden rounded bg-black"
                                aria-label={`Open the tomogram of ${row.tsId}`} title="Open in the tomography viewer"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setViewing({ tsId: row.tsId, kind: "tomogram" });
                                }}>
                          <TomogramSlice projectId={projectId} setId={monitor.tomograms.setId} itemId={row.tomogramId}
                                         size={THUMBNAIL_SIZE} />
                        </button>
                      ) : <div className="h-12 w-12 rounded bg-black" />}
                    </td>
                    <td className="px-2 py-1 text-app-text">{row.tsId}</td>
                    <Cell value={`${row.enabledTilts ?? row.tilts}/${row.tilts}${row.complete ? "" : " …"}`}
                          alerted={past(row, "minTilts")} />
                    <Cell value={row.angleMin === undefined || row.angleMax === undefined ? "—"
                      : `${row.angleMin.toFixed(0)}° / ${row.angleMax.toFixed(0)}°`} alerted={past(row, "minAngleSpan")} />
                    <Cell value={number(row.dose, 0, " e/Å²")} alerted={false} />
                    <Cell value={row.defocusU === undefined ? "—" : `${(row.defocusU / 10000).toFixed(2)} µm`}
                          alerted={past(row, "minDefocus", "maxDefocus")} />
                    <Cell value={number(row.astigmatism, 0, " Å")} alerted={past(row, "maxAstigmatism")} />
                    <Cell value={number(row.resolution, 1, " Å")} alerted={past(row, "maxResolution")} />
                    <Cell value={row.failedCtfTilts === undefined ? "—" : String(row.failedCtfTilts)}
                          alerted={past(row, "maxFailedCtfTilts")} />
                    <Cell value={number(row.residual, 2, " px")} alerted={past(row, "maxResidual")} />
                    <td className="px-2 py-1 text-center">
                      {row.aligned ? <Check className="mx-auto h-4 w-4 text-app-success" aria-label="aligned" /> : "—"}
                    </td>
                    {picking ? (
                      <td className="px-2 py-1 text-right">
                        {row.particles === undefined ? "—" : (
                          <button type="button" className="text-app-accent hover:underline"
                                  aria-label={`Open the particles of ${row.tsId}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setViewing({ tsId: row.tsId, kind: "particles" });
                                  }}>
                            {row.particles.toLocaleString()}
                          </button>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}


      {viewed ? (
        <FloatingWindow open onClose={() => setViewing(null)} title={`${viewing?.tsId} · ${viewed.label}`}
                        ariaLabel={`Tomography viewer of ${viewing?.tsId}`} closeAriaLabel="Close the tomography viewer"
                        initialWidth="80vw" initialHeight="84vh" minWidth={760} minHeight={560}
                        container={rootRef.current?.ownerDocument.body ?? undefined}>
          <IntegratedTomographyViewer projectId={String(projectId)} protocolId={viewed.protocolId} outputName={viewed.outputName}
                                      protocolLabel={viewed.label} pointerClass={viewed.pointerClass}
                                      initialTsId={viewing?.tsId} />
        </FloatingWindow>
      ) : null}
    </div>
  );
}
