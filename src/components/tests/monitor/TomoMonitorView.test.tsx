import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import StreamingMonitorView from "@/components/monitor/StreamingMonitorView";
import type { StreamingMonitor, TomoMonitor, TomoMonitorTiltSeries } from "@/services/ProjectService";
import { POLL_STORAGE_KEY } from "@/components/monitor/streaming-monitor-data";
import { createProjectServiceMock, renderWithProviders } from "@/components/tests/test-utils";

const { wall } = vi.hoisted(() => ({
  // Plotly gives a zoom back in local wall time, with no zone (see plotlyTime)
  wall: (iso: string) => {
    const date = new Date(iso);
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  },
}));

vi.mock("react-plotly.js", () => ({
  default: ({ data, layout, onClick, onRelayout }: { layout?: { xaxis?: { type?: string; range?: unknown[] } }; onRelayout?: (event: Record<string, unknown>) => void; data: Array<{ name: string; x: unknown[]; customdata?: unknown[][] }>; onClick?: (event: unknown) => void }) => (
    <div data-testid="mock-plotly" data-time-range={JSON.stringify(layout?.xaxis?.range ?? [])}>
      {onRelayout ? <>
        <button type="button" aria-label={`Zoom time ${data[0]?.name}`} onClick={() => onRelayout({
          "xaxis.range[0]": wall("2026-10-22T11:45:00Z"), "xaxis.range[1]": wall("2026-10-22T12:00:00Z"),
        })}>Zoom time</button>
        <button type="button" aria-label={`Reset time ${data[0]?.name}`} onClick={() => onRelayout({ "xaxis.autorange": true })}>Reset time</button>
      </> : null}
      {data.map((serie) => (
        <button key={serie.name} type="button" data-points={serie.x.length} data-first-x={String(serie.x[0])}
                onClick={() => onClick?.({ points: [{ customdata: serie.customdata?.[0] }], event: { button: 0 } })}>
          {serie.name}
        </button>
      ))}
    </div>
  ),
}));

// The tomography viewer reads its outputs from the server: it says what it was opened on
vi.mock("@/components/analyze/integrated-tomography-viewer", () => ({
  default: ({ protocolId, outputName, pointerClass, initialTsId }: { protocolId: string; outputName: string;
    pointerClass: string; initialTsId: string }) => (
    <div data-testid="tomography-viewer">{`${protocolId}:${outputName}:${pointerClass}:${initialTsId}`}</div>
  ),
}));

const THRESHOLDS = {
  minDefocus: 1000, maxDefocus: 40000, maxAstigmatism: 1000, maxResolution: null, maxFrameShift: 10, maxTotalDrift: 45,
  minParticles: null, minTilts: 30, minAngleSpan: 50, maxFailedCtfTilts: null, maxResidual: null, maxDoseDifference: 5,
  maxMoviePauseMinutes: 10, maxStageStallMinutes: 15, maxTiltPauseMinutes: 10, maxTiltSeriesStallMinutes: 30,
};

function spa(stages: StreamingMonitor["stages"] = []): StreamingMonitor {
  return {
    now: "", streaming: false, stages, flow: null, acquisitions: [], acquisitionSetId: null, ctfOutputs: [], coordinatesOutputs: [], classesOutputs: [], thresholds: THRESHOLDS,
    series: { setId: null, kind: null, reset: false, lastRowId: null, more: false, points: [] },
    classes: null, tomography: true,
    picking: { setId: null, reset: false, lastRowId: null, complete: true, counts: {} },
    dose: { key: null, label: null, reset: false, lastRowId: null, more: false, points: [] },
  };
}

function row(id: number, tsId: string, extra: Partial<TomoMonitorTiltSeries> = {}): TomoMonitorTiltSeries {
  return { id, tsId, time: "2026-10-22T12:00:00Z", enabled: true, tilts: 41, complete: true, enabledTilts: 41,
           angleMin: -60, angleMax: 60, dose: 120, defocusU: 30000, astigmatism: 400, aligned: true, alerts: [], ...extra };
}

function tomo(rows: TomoMonitorTiltSeries[], flow: TomoMonitor["flow"] = null): TomoMonitor {
  return {
    now: "", streaming: true, flow, acquisitions: [], acquisitionSetId: null,
    stages: [
      { stage: "tiltseries", setId: 10, protocolId: "1", protocolClassName: "ProtComposeTS", label: "compose",
        status: "running", outputName: "tiltSeries", setClassName: "SetOfTiltSeries", items: 3, maxItemId: 3,
        streaming: true, perMinute: 0.2, trend: "steady", behind: null },
      { stage: "tomograms", setId: 50, protocolId: "5", protocolClassName: "ProtImodTomoReconstruction",
        label: "reconstruct", status: "running", outputName: "Tomograms", setClassName: "SetOfTomograms", items: 1,
        maxItemId: 1, streaming: true, perMinute: 0.1, trend: "steady", behind: 2 },
    ],
    tiltSeriesOutputs: [{ setId: 10, protocolId: "1", label: "compose", outputName: "tiltSeries" }],
    tomograms: { setId: 50, protocolId: "5", outputName: "Tomograms" },
    thresholds: THRESHOLDS,
    tiltSeries: rows,
  };
}

function render(tomoAnswer: TomoMonitor, spaAnswer = spa(), extra = {}) {
  const service = createProjectServiceMock({
    fetchStreamingMonitor: vi.fn().mockResolvedValue(spaAnswer),
    fetchTomoMonitor: vi.fn().mockResolvedValue(tomoAnswer),
    fetchTomoMonitorTiltSeries: vi.fn().mockResolvedValue({ tsId: "TS_01", tilts: [
      { acqOrder: 1, angle: -3, enabled: true, defocusU: 30000, shiftX: 2, shiftY: 1, residual: 0.8 },
      { acqOrder: 2, angle: 0, enabled: false, ctfFailed: true },
    ] }),
    fetchTomoMonitorSliceObjectUrl: vi.fn().mockResolvedValue({ url: "blob:slice", revoke: vi.fn() }),
    ...extra,
  });
  renderWithProviders(<StreamingMonitorView projectId={7} />, { service });
  return service as any;
}

afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
  window.localStorage.removeItem(POLL_STORAGE_KEY);
});

describe("The tomography view of the monitor", () => {
  it.each([true, false])("uses the active view for the streaming badge (tomography streaming: %s)", async (streaming) => {
    const tomoAnswer = { ...tomo([row(1, "TS_01")]), streaming };
    const spaAnswer = spa([tomoAnswer.stages[0]]);
    spaAnswer.streaming = !streaming;
    render(tomoAnswer, spaAnswer);
    await screen.findByRole("tab", { name: "Tomography" });
    expect(screen.getByText(!streaming ? "Streaming" : "Not streaming")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Tomography" }));
    await screen.findByTestId("tomo-monitor");
    await waitFor(() => expect(screen.getByText(streaming ? "Streaming" : "Not streaming")).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: streaming ? "Streaming monitor" : "Quality overview" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Single particle" }));
    expect(screen.getByText(!streaming ? "Streaming" : "Not streaming")).toBeInTheDocument();
  });

  it("shows itself when the project has tilt series and no single particle stream", async () => {
    render(tomo([row(1, "TS_01", { tomogramId: 7 }), row(2, "TS_02"), row(3, "TS_03", { complete: false, tilts: 12, enabledTilts: 12 })]));

    expect(await screen.findByTestId("tomo-monitor")).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.getByText("2 waiting")).toBeInTheDocument();
    // Newest first; the incomplete one says it is still arriving
    expect(screen.getAllByTestId("tilt-series-row").map((r) => r.textContent)).toEqual([
      expect.stringContaining("TS_03"), expect.stringContaining("TS_02"), expect.stringContaining("TS_01")]);
    expect(screen.getByText("12/12 …")).toBeInTheDocument();
    expect(screen.getAllByTestId("tomo-session-plot")).toHaveLength(3);
  });

  it("tells a pause of the acquisition in tilts, and a stage with tilt series waiting that gives nothing", async () => {
    render(tomo([row(1, "TS_01")], {
      acquisition: "paused", unit: "tilt series", activityUnit: "tilts", items: 3, protocolId: "1", label: "compose",
      lastItemAt: "2026-10-28T11:48:00Z", idleMinutes: 12, stalled: [
        { stage: "ctftomo", protocolId: "2", label: "ctffind", behind: 2, minutes: 40, protocolStatus: "running" }],
      complete: false,
    }));

    expect(await screen.findByText(/No new tilts for 12 min/)).toBeInTheDocument();
    expect(screen.getByText(/no progress for 40 min, with 2 waiting/)).toBeInTheDocument();
  });

  it("follows the tilt series chosen among several, told apart by their protocol's badge", async () => {
    const data = tomo([row(1, "TS_01")]);
    data.tiltSeriesOutputs.push({ setId: 11, protocolId: "2", label: "other", outputName: "tiltSeries", status: "finished" });
    const service = render(data);

    fireEvent.click(await screen.findByRole("combobox", { name: "Tilt series to follow" }));
    const list = await screen.findByRole("listbox", { name: "Tilt series to follow" });
    const options = within(list).getAllByRole("option");
    expect(options.map((option) => within(option).getByTestId("protocol-number-badge").textContent)).toEqual(["1", "2"]);
    expect(within(options[1]).getByRole("img", { name: "finished" })).toBeInTheDocument();
    fireEvent.click(options[1]);

    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenLastCalledWith(7, expect.objectContaining({ tsSetId: 11 })));
  });

  it("offers each stage in the order of the processing, and a new alignment makes the later ones be chosen again", async () => {
    const choice = (setId: number, protocolId: string, label: string, outputName: string) =>
      ({ setId, protocolId, label, outputName, status: "finished" });
    const data = {
      ...tomo([row(1, "TS_01")]),
      ctfOutputs: [choice(20, "3", "ctf", "CTFTomoSeries")],
      alignedOutputs: [choice(30, "4", "align A", "TiltSeries"), choice(31, "6", "align B", "TiltSeries")],
      tomogramsOutputs: [choice(50, "5", "reconstruct", "Tomograms")],
      pickingOutputs: [choice(60, "7", "pick", "coordinates")],
    };
    const service = render(data);

    await screen.findByRole("combobox", { name: "Alignment to follow" });
    const order = ["Tilt series to follow", "Tomography CTF to follow", "Alignment to follow", "Tomograms to follow",
                   "3D picking to follow"];
    const boxes = screen.getAllByRole("combobox").map((box) => box.getAttribute("aria-label"))
      .filter((name) => order.includes(name ?? ""));
    expect(boxes).toEqual(order);

    fireEvent.click(screen.getByRole("combobox", { name: "Alignment to follow" }));
    const list = await screen.findByRole("listbox", { name: "Alignment to follow" });
    fireEvent.click(within(list).getAllByRole("option")[1]);

    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenLastCalledWith(7, expect.objectContaining({
      alignedSetId: 31, tomogramsSetId: null, pickingSetId: null })));
  });

  it("follows another acquisition of tilt series when chosen", async () => {
    const acquisitions = [
      { setId: 10, stage: "tiltseriesmovies" as const, protocolId: "1", label: "import grid 1", outputName: "TiltSeriesMovies",
        items: 12, streaming: false, lastItemAt: null },
      { setId: 15, stage: "tiltseries" as const, protocolId: "9", label: "import grid 2", outputName: "tiltSeries",
        items: 2, streaming: true, lastItemAt: null },
    ];
    const service = render({ ...tomo([row(1, "TS_01")]), acquisitions, acquisitionSetId: 15 });

    fireEvent.click(await screen.findByRole("combobox", { name: "Acquisition to follow" }));
    const list = await screen.findByRole("listbox", { name: "Acquisition to follow" });
    const first = within(list).getAllByRole("option")[0];
    expect(first).toHaveTextContent("import grid 1");
    expect(first).toHaveTextContent("12 tilt series");
    expect(within(first).getByTestId("protocol-number-badge")).toHaveTextContent("1");
    fireEvent.click(first);

    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenLastCalledWith(7, expect.objectContaining({ tsSetId: null, acquisitionSetId: 10 })));
  });

  it("shows the central slice of each tomogram once", async () => {
    const service = render(tomo([row(1, "TS_01", { tomogramId: 7 }), row(2, "TS_02")]));

    await screen.findByTestId("tomo-monitor");
    await waitFor(() => expect(service.fetchTomoMonitorSliceObjectUrl).toHaveBeenCalledTimes(1));
    expect(service.fetchTomoMonitorSliceObjectUrl.mock.calls[0].slice(0, 3)).toEqual([7, 50, 7]);
  });

  it("marks in red what goes past a threshold and lists the runs of tilt series", async () => {
    render(tomo([row(1, "TS_01", { enabledTilts: 20, alerts: ["minTilts"] }),
                 row(2, "TS_02", { enabledTilts: 25, alerts: ["minTilts"] })]));

    expect(await screen.findByText("20/41")).toHaveClass("text-app-danger");
    fireEvent.click(await screen.findByRole("button", { name: "Alerts, 1 new" }));
    const panel = screen.getByRole("complementary", { name: "Alerts" });
    expect(within(panel).getByText("Fewer tilts than 30 tilts")).toBeInTheDocument();
    expect(within(panel).getByText(/2 tilt series in a row/)).toBeInTheDocument();

    // The alert opens its tilt series in the tomography view
    fireEvent.click(within(panel).getByRole("button", { name: "TS_01" }));
    expect(await screen.findByRole("region", { name: "Tilt series TS_01" })).toBeInTheDocument();
  });

  it("counts again only the alerts not seen yet, also after reopening the monitor", async () => {
    render(tomo([row(1, "TS_01", { enabledTilts: 20, alerts: ["minTilts"] })]));
    fireEvent.click(await screen.findByRole("button", { name: "Alerts, 1 new" }));
    fireEvent.click(screen.getByRole("button", { name: "Close the alerts" }));

    expect(screen.getByRole("button", { name: "Alerts" })).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("scipionweb.monitor.seenAlerts.7") ?? "[]")).toEqual(["tilt series:minTilts:1"]);
  });

  it("opens the pipeline with the movies of the tilts, and tells what waits for motion correction", async () => {
    const answer = tomo([row(1, "TS_01")]);
    answer.stages = [{
      stage: "tiltseriesmovies", setId: 5, protocolId: "0", protocolClassName: "ProtImportTsMovies", label: "import",
      status: "running", outputName: "outputTiltSeriesM", setClassName: "SetOfTiltSeriesM", items: 4, maxItemId: 4,
      streaming: true, perMinute: 0.3, trend: "steady", behind: null,
    }, { ...answer.stages[0], behind: 3 }, ...answer.stages.slice(1)];
    render(answer);

    const cards = await screen.findAllByTestId("monitor-stage");
    expect(cards[0]).toHaveTextContent("Tilt series movies");
    expect(cards[1]).toHaveTextContent("3 waiting");
    expect(cards[0].getAttribute("data-phase-hue")).toBe(cards[1].getAttribute("data-phase-hue"));
  });

  it("says why a session plot has nothing to draw", async () => {
    // Tomograms, but no CTF estimation and no residual: an alignment without fiducials
    render(tomo([row(1, "TS_01", { defocusU: undefined })]));

    await screen.findByTestId("tomo-monitor");
    const empty = screen.getAllByTestId("empty-plot").map((plot) => plot.textContent);
    expect(empty).toEqual([
      "Mean defocusNo CTF estimation of these tilt series in the stream yet.",
      "Alignment residualNo residual: only a fiducial alignment (IMOD) writes one; other aligners, such as AreTomo, do not.",
    ]);
  });

  it("draws the thresholds of each session plot as lines", async () => {
    render(tomo([row(1, "TS_01", { residual: 1.5 })]));

    await screen.findByTestId("tomo-monitor");
    const lines = screen.getAllByTestId("tomo-session-plot").map((plot) => plot.getAttribute("data-threshold-lines"));
    // In the order of the processing: at least 30 tilts, defocus between 1000 and 40000 A; the residual has no
    // threshold set
    expect(lines).toEqual(["30", "1000,40000", ""]);
  });

  it("opens the tilts of a tilt series by angle", async () => {
    const service = render(tomo([row(1, "TS_01", { tomogramId: 7 })]));

    fireEvent.click((await screen.findAllByTestId("tilt-series-row"))[0]);

    const detail = await screen.findByRole("region", { name: "Tilt series TS_01" });
    await waitFor(() => expect(within(detail).getAllByTestId("tilt-plot")).toHaveLength(3));
    expect(service.fetchTomoMonitorTiltSeries).toHaveBeenCalledWith(7, "TS_01", { tsSetId: null });
    expect(within(detail).getByText("Tomogram, central slice")).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole("button", { name: "Close the tilt series" }));
    expect(screen.queryByRole("region", { name: "Tilt series TS_01" })).not.toBeInTheDocument();
  });

  it("hides tomography sections while preserving its output selector and polling", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const data = tomo([row(1, "TS_01")]);
    data.tiltSeriesOutputs.push({ setId: 11, protocolId: "2", label: "other", outputName: "tiltSeries" });
    const service = render(data);
    await screen.findByTestId("tomo-monitor");
    fireEvent.click(screen.getByRole("button", { name: "Customize view" }));
    const picker = screen.getByRole("dialog", { name: "Customize monitor view" });
    expect(within(picker).queryByRole("checkbox", { name: "2D classes" })).not.toBeInTheDocument();
    fireEvent.click(within(picker).getByRole("checkbox", { name: "Mean defocus" }));
    fireEvent.click(within(picker).getByRole("checkbox", { name: "Pipeline" }));
    fireEvent.click(within(picker).getByRole("checkbox", { name: "Tilt series table" }));
    expect(screen.getAllByTestId("tomo-session-plot")).toHaveLength(2);
    expect(screen.queryByTestId("tilt-series-row")).not.toBeInTheDocument();
    expect(document.querySelector('section[aria-label="Tomography pipeline"]')).toBeNull();
    fireEvent.keyDown(picker, { key: "Escape" });
    expect(screen.getByRole("combobox", { name: "Tilt series to follow" })).toBeInTheDocument();
    await act(async () => { vi.advanceTimersByTime(15100); });
    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(2));
  });

  it("summarizes completed and arriving tilt series separately before the pipeline", async () => {
    render(tomo([row(1, "TS_01"), row(2, "TS_02", { complete: false, enabledTilts: 5 })]));
    const summary = await screen.findByRole("region", { name: "Quality summary" });
    expect(within(summary).getByTestId("quality-within-percent")).toHaveTextContent("100%");
    expect(within(summary).getByText("Incomplete series").nextElementSibling).toHaveTextContent("1");
    expect(within(summary).getByTestId("quality-assessment-coverage")).toHaveTextContent("50%");
    expect(summary.compareDocumentPosition(screen.getByRole("region", { name: "Tomography pipeline" }))
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("changes the tomography summary window independently of SPA", async () => {
    const service = render(tomo([row(1, "TS_01"), row(2, "TS_02"), row(3, "TS_03")]), spa(),
      { saveStreamingMonitorThresholds: vi.fn() });
    await screen.findByRole("region", { name: "Quality summary" });
    fireEvent.click(screen.getByRole("button", { name: "Thresholds" }));
    expect(screen.getByLabelText("Quality summary window")).toHaveValue(20);
    fireEvent.change(screen.getByLabelText("Quality summary window"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Latest 2 tilt series · window of 2")).toBeInTheDocument();
    expect(service.saveStreamingMonitorThresholds).not.toHaveBeenCalled();
    expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(1);
  });

  it("removes hidden tomography plots from the quality summary and its score", async () => {
    render(tomo([row(1, "TS_01", { defocusU: 45000 })]));
    await screen.findByRole("region", { name: "Quality summary" });
    expect(screen.getByTestId("quality-within-percent")).toHaveTextContent("0%");
    fireEvent.click(screen.getByRole("button", { name: "Customize view" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Mean defocus" }));
    expect(screen.queryByTestId("quality-metric-defocus")).not.toBeInTheDocument();
    expect(screen.getByTestId("quality-within-percent")).toHaveTextContent("100%");
    expect(screen.getAllByTestId("tomo-session-plot")).toHaveLength(2);
  });

  it("shares time filtering and zoom across tomography plots while retaining an open detail outside the interval", async () => {
    const next = tomo([
      row(1, "TS_01", { time: "2026-10-22T09:00:00Z", residual: 1 }),
      row(2, "TS_02", { time: "2026-10-22T11:35:00Z", residual: 1 }),
      row(3, "TS_03", { time: "2026-10-22T11:55:00Z", residual: 1 }),
    ]);
    next.now = "2026-10-22T12:00:00Z";
    const service = render(next);
    await screen.findByTestId("tomo-monitor");
    fireEvent.click(screen.getByText("TS_01"));
    await screen.findByRole("region", { name: "Tilt series TS_01" });
    fireEvent.change(screen.getByRole("combobox", { name: "Chart time range" }), { target: { value: "30m" } });
    expect(screen.getAllByTestId("tilt-series-row")).toHaveLength(2);
    expect(screen.getByTestId("tomo-complete-count")).toHaveTextContent("2");
    expect(screen.getByRole("region", { name: "Tilt series TS_01" })).toBeInTheDocument();
    expect(screen.getByText("Latest 3 tilt series · window of 20")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom time Mean defocus" }));
    expect(screen.getAllByTestId("tilt-series-row")).toHaveLength(1);
    expect(screen.getByTestId("tomo-complete-count")).toHaveTextContent("1");
    const ranges = screen.getAllByTestId("tomo-session-plot")
      .map((plot) => within(plot).getByTestId("mock-plotly").getAttribute("data-time-range"));
    expect(new Set(ranges).size).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Reset time Mean defocus" }));
    expect(screen.getAllByTestId("tilt-series-row")).toHaveLength(3);
    expect(screen.getByTestId("tomo-complete-count")).toHaveTextContent("3");
    expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(1);
    expect(service.fetchTomoMonitorTiltSeries).toHaveBeenCalledTimes(1);
  });

  it("summarizes tomography facts, inspects angular shortfalls and hides either summary independently", async () => {
    const data = tomo([
      row(1, "TS_01", { enabledTilts: 38, angleMin: -40 }), row(2, "TS_02"),
      row(3, "TS_03", { complete: false, tilts: 5, enabledTilts: 5, angleMin: -5, angleMax: 5 }),
      row(4, "TS_04", { enabledTilts: undefined, angleMin: undefined }),
    ]);
    const service = render(data);
    const summary = await screen.findByRole("region", { name: "Tomography summary" });
    expect(within(summary).getByTestId("tomo-complete-count")).toHaveTextContent("3");
    expect(within(summary).getByTestId("tomo-incomplete-count")).toHaveTextContent("1");
    expect(within(summary).getByTestId("tomo-outside-count")).toHaveTextContent("1");
    expect(within(summary).getByTestId("tomo-excluded-tilts")).toHaveTextContent("3");
    expect(within(summary).getByTestId("tomo-angular-coverage")).toHaveTextContent("1 / 2");
    fireEvent.click(within(summary).getByRole("button", { name: "Inspect TS_01" }));
    expect(await screen.findByRole("region", { name: "Tilt series TS_01" })).toBeInTheDocument();
    expect(service.fetchTomoMonitorTiltSeries).toHaveBeenCalledWith(7, "TS_01", { tsSetId: null });
    fireEvent.click(screen.getByRole("button", { name: "Customize view" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Angular coverage" }));
    expect(screen.queryByTestId("tomo-angular-coverage")).not.toBeInTheDocument();
    expect(screen.queryByTestId("quality-metric-angle")).not.toBeInTheDocument();
    expect(screen.getByTestId("tomo-outside-count")).toHaveTextContent("0");
    fireEvent.click(screen.getByRole("checkbox", { name: "Tomography summary" }));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Customize monitor view" }), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Tomography summary" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Quality summary" })).toBeInTheDocument();
    expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(1);
  });

  it("asks again as often as chosen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const service = render(tomo([row(1, "TS_01")]));
    await screen.findByTestId("tomo-monitor");

    await act(async () => {
      vi.advanceTimersByTime(15100);
    });

    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(2));
  });

  it("automatically saves a tomography plot threshold", async () => {
    const service = render(tomo([row(1, "TS_01")]), spa(),
      { saveStreamingMonitorThresholds: vi.fn().mockResolvedValue({ ...THRESHOLDS, minTilts: 40 }) });
    const slider = await screen.findByRole("slider", { name: "Fewer tilts than slider" });
    expect(slider).toHaveValue("30");
    fireEvent.change(slider, { target: { value: "40" } });
    expect(slider).toHaveValue("40");
    expect(service.saveStreamingMonitorThresholds).not.toHaveBeenCalled();
    await waitFor(() => expect(service.saveStreamingMonitorThresholds).toHaveBeenCalledWith(7, { ...THRESHOLDS, minTilts: 40 }));
    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(2));
  });

  it("edits the tomography thresholds in its view", async () => {
    const service = render(tomo([row(1, "TS_01")]), spa(),
                           { saveStreamingMonitorThresholds: vi.fn().mockResolvedValue(THRESHOLDS) });
    await screen.findByTestId("tomo-monitor");

    fireEvent.click(screen.getByRole("button", { name: "Thresholds" }));
    expect(screen.getByLabelText("Fewer tilts than")).toHaveValue(30);
    expect(screen.queryByLabelText("Total drift above")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Alignment residual above"), { target: { value: "1.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(service.saveStreamingMonitorThresholds).toHaveBeenCalledWith(7, expect.objectContaining({
      minTilts: 30, maxResidual: 1.5 })));
    expect(service.saveStreamingMonitorThresholds.mock.calls[0][1]).toHaveProperty("maxTotalDrift", THRESHOLDS.maxTotalDrift);
    await waitFor(() => expect(service.fetchTomoMonitor).toHaveBeenCalledTimes(2));
  });

  it("is a quality overview of the tilt series when nothing streams", async () => {
    const finished = tomo([row(5, "TS_05"), row(2, "TS_02")]);
    finished.streaming = false;
    render(finished);

    expect(await screen.findByRole("heading", { name: "Quality overview" })).toBeInTheDocument();
    expect(screen.queryByText(/waiting/)).not.toBeInTheDocument();
    // The tilt series in their order: the oldest (TS_02) is the first
    expect(screen.getByRole("button", { name: "Mean defocus" })).toHaveAttribute("data-first-x", "1");
  });

  it("has a tab for each stream when the project has both", async () => {
    const both = spa([{ stage: "micrographs", setId: 20, protocolId: "2", protocolClassName: "ProtMotionCorr",
                        label: "motioncor", status: "running", outputName: "outputMicrographs",
                        setClassName: "SetOfMicrographs", items: 4, maxItemId: 4, streaming: true, perMinute: 1,
                        trend: "steady", behind: null }]);
    render(tomo([row(1, "TS_01")]), both);

    const tabs = await screen.findByRole("tablist", { name: "Monitor view" });
    expect(screen.queryByTestId("tomo-monitor")).not.toBeInTheDocument();
    fireEvent.click(within(tabs).getByRole("tab", { name: "Tomography" }));

    expect(await screen.findByTestId("tomo-monitor")).toBeInTheDocument();
  });

  it("shows the particles picked on each tomogram, and opens a tomogram with them", async () => {
    const answer = tomo([row(1, "TS_01", { tomogramId: 7, particles: 120 }), row(2, "TS_02")]);
    answer.stages = [...answer.stages, {
      stage: "coordinates3d", setId: 60, protocolId: "6", protocolClassName: "ProtPick3D", label: "picking",
      status: "running", outputName: "coordinates", setClassName: "SetOfCoordinates3D", items: 120, maxItemId: 120,
      streaming: true, perMinute: 4, trend: "steady", behind: 0, tomogramsPicked: 1, boxSize: 40,
      pickedFrom: { protocolId: "20", label: "cryocare", outputName: "Tomograms", items: 1 },
    }];
    render(answer);

    expect(await screen.findByText("from 1 tomograms")).toBeInTheDocument();
    expect(screen.getByTitle("Picks the 1 tomograms of cryocare (Tomograms)")).toHaveTextContent("from cryocare");
    expect(screen.getAllByTestId("tomo-session-plot")).toHaveLength(4);
    expect(screen.getByRole("button", { name: "Particles per tomogram" })).toHaveAttribute("data-points", "1");

    fireEvent.click(screen.getByRole("button", { name: "Open the particles of TS_01" }));
    expect(await screen.findByTestId("tomography-viewer")).toHaveTextContent("6:coordinates:SetOfCoordinates3D:TS_01");
    // Opening the particles does not open the tilts of the row
    expect(screen.queryByRole("region", { name: "Tilt series TS_01" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close the tomography viewer" }));
    await waitFor(() => expect(screen.queryByTestId("tomography-viewer")).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Particles per tomogram" }));
    expect(await screen.findByTestId("tomography-viewer")).toHaveTextContent("6:coordinates:SetOfCoordinates3D:TS_01");
  });

  it("opens a tomogram in the tomography viewer, from the table and from the tilt series", async () => {
    render(tomo([row(1, "TS_01", { tomogramId: 7 })]));

    fireEvent.click(await screen.findByRole("button", { name: "Open the tomogram of TS_01" }));
    expect(await screen.findByTestId("tomography-viewer")).toHaveTextContent("5:Tomograms:SetOfTomograms:TS_01");
    expect(screen.queryByRole("region", { name: "Tilt series TS_01" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Close the tomography viewer" }));
    fireEvent.click(screen.getAllByTestId("tilt-series-row")[0]);
    const detail = await screen.findByRole("region", { name: "Tilt series TS_01" });
    fireEvent.click(within(detail).getByRole("button", { name: "Open the tomogram of TS_01" }));
    expect(await screen.findByTestId("tomography-viewer")).toHaveTextContent("5:Tomograms:SetOfTomograms:TS_01");
  });

  it("has no particles plot or column without a 3D picking", async () => {
    render(tomo([row(1, "TS_01", { tomogramId: 7 })]));

    await screen.findByTestId("tomo-monitor");
    expect(screen.getAllByTestId("tomo-session-plot")).toHaveLength(3);
    expect(screen.queryByRole("columnheader", { name: "Particles" })).not.toBeInTheDocument();
  });
});
