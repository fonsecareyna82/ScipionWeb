import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ProtocolViewerDiscoveryDialog from "@/components/protocol/ProtocolViewerDiscoveryDialog";

const fetchProtocolViewerCandidates = vi.fn();
const fetchProtocolViewerRuntimePreview = vi.fn();
const runProtocolViewerAction = vi.fn();
const runProtocolViewerWizard = vi.fn();
// Stable service identity: an unstable mock re-triggers the loading effects.
const mockProjectService = {
  fetchProtocolViewerCandidates, fetchProtocolViewerRuntimePreview, runProtocolViewerAction, runProtocolViewerWizard,
};
vi.mock("@/ProjectServiceContext", () => ({useProjectService: () => mockProjectService}));
vi.mock("@/components/analyze/analyze-output-dialog", () => ({
  default: (props: {outputName: string; displayName?: string; protocolId: number;
    outputRaw: {pointerClass?: string} | null; metadataFile?: {initialTable?: string | null} | null}) => (
    <div data-testid="analyze-output-dialog">
      {`${props.protocolId}|${props.outputName}|${props.displayName ?? ""}|${props.outputRaw?.pointerClass ?? ""}|${props.metadataFile?.initialTable ?? ""}`}
    </div>
  ),
}));

const viewerId = "xmipp3.viewers.XmippCL2DViewer";
const viewer = {id: viewerId, name: "XmippCL2DViewer", webReady: false, viewerKind: "protocol-form"};

function field(name: string, label: string, control = "text", extras: Record<string, unknown> = {}) {
  return {
    name, label, control, readOnly: true, executionAllowed: false,
    hidden: false, hiddenAttributeAvailable: true, pending: false,
    visibility: "visible", visible: true, conditionState: "none", hasCondition: false,
    ...extras,
  };
}

function runtimePreview(overrides: Record<string, unknown> = {}) {
  return {
    status: "runtime-preview", source: "isolated-worker",
    projectId: 1, protocolId: "7", viewerId,
    fieldsDiscovered: 3, omittedFields: 0,
    webReady: false, renderable: false, executionAllowed: false,
    sections: [{label: "Visualization", fields: [
      field("doShowLastLevel", "Level to visualize", "select", {choices: ["last", "selection"], default: "0"}),
      field("classesToShow", "What to show", "select", {choices: ["classes", "cores"], default: "0"}),
      field("showConvergence", "Visualize convergence", "label"),
    ], groups: []}],
    actions: ["classesToShow", "showConvergence"],
    ...overrides,
  };
}

function actionReply(action: string, items: unknown[], extra: Record<string, unknown> = {}) {
  return {status: "viewer-action", projectId: 1, protocolId: "7", viewerId, action,
    items, messages: [], omittedItems: 0, ...extra};
}

function renderDialog(projectId: number | string = 1, protocolId: number | string = 7) {
  return render(<ProtocolViewerDiscoveryDialog open onClose={vi.fn()} projectId={projectId} protocolId={protocolId} />);
}

async function form() {
  renderDialog();
  return screen.findByTestId("protocol-viewer-runtime-preview");
}

describe("protocol viewers built from the plugin's runtime form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchProtocolViewerCandidates.mockResolvedValue({viewers: [viewer], runtimePreviewAvailable: true});
    fetchProtocolViewerRuntimePreview.mockResolvedValue(runtimePreview());
  });

  it("opens the only viewer's form directly with the exact protocol identity", async () => {
    await form();
    expect(fetchProtocolViewerRuntimePreview).toHaveBeenCalledTimes(1);
    const [projectId, protocolId, id, opts] = fetchProtocolViewerRuntimePreview.mock.calls[0];
    expect([projectId, protocolId, id]).toEqual(["1", "7", viewerId]);
    expect(opts.signal).toBeInstanceOf(AbortSignal);
  });

  it("lists only protocol viewers, not viewers of single objects", async () => {
    fetchProtocolViewerCandidates.mockResolvedValue({runtimePreviewAvailable: true, viewers: [
      viewer, {id: "pwem.viewers.DataViewer", name: "DataViewer", viewerKind: "simple"},
    ]});
    renderDialog();
    await screen.findByTestId("protocol-viewer-runtime-preview");
    expect(screen.queryByText("DataViewer")).not.toBeInTheDocument();
  });

  it("keeps the static description when the server does not offer runtime viewers", async () => {
    fetchProtocolViewerCandidates.mockResolvedValue({viewers: [viewer]});
    renderDialog();
    fireEvent.click(await screen.findByRole("button", {name: "Show details for XmippCL2DViewer"}));
    expect(screen.getByTestId("protocol-viewer-details")).toBeInTheDocument();
    expect(fetchProtocolViewerRuntimePreview).not.toHaveBeenCalled();
  });

  it("shows an eye only next to the fields the viewer can show", async () => {
    const result = await form();
    expect(within(result).getByRole("button", {name: "Show What to show"})).toBeInTheDocument();
    expect(within(result).getByRole("button", {name: "Show Visualize convergence"})).toBeInTheDocument();
    expect(within(result).queryByRole("button", {name: "Show Level to visualize"})).not.toBeInTheDocument();
  });

  it("rejects forms for another protocol or claiming execution rights", async () => {
    fetchProtocolViewerRuntimePreview.mockResolvedValue(runtimePreview({protocolId: "8"}));
    renderDialog();
    expect(await screen.findByText("The viewer form could not be read.")).toBeInTheDocument();
  });

  it("runs the wizards of the viewer form, like its color scale, and fills the form", async () => {
    fetchProtocolViewerRuntimePreview.mockResolvedValue(runtimePreview({
      sections: [{label: "Visualization", fields: [], groups: [{label: "Colored resolution", fields: [
        field("highest", "Highest", "number", {default: "19.4"}),
        field("lowest", "Lowest", "number", {default: "5"}),
      ]}]}],
      actions: [],
      wizards: {highest: "xmipp3.wizards.ColorScaleWizard", lowest: "xmipp3.wizards.ColorScaleWizard"},
    }));
    runProtocolViewerWizard
      .mockResolvedValueOnce({status: "dialog", step: 0, messages: [], dialog: {type: "form", title: "Color scale wizard",
        fields: [{name: "lowest", label: "Lowest", kind: "number", value: 5},
          {name: "highest", label: "Highest", kind: "number", value: 19.4}]}})
      .mockResolvedValueOnce({status: "done", paramUpdates: {lowest: 2, highest: 6}, messages: []});
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Wizard for Highest"}));
    const dialog = await screen.findByRole("dialog", {name: "Color scale wizard"});
    expect(runProtocolViewerWizard).toHaveBeenCalledWith("1", "7", expect.objectContaining({
      viewerId, paramName: "highest", wizardId: "xmipp3.wizards.ColorScaleWizard",
      values: {highest: 19.4, lowest: 5}, answers: []}));
    fireEvent.change(within(dialog).getByLabelText("Lowest"), {target: {value: "2"}});
    fireEvent.click(within(dialog).getByRole("button", {name: "Apply"}));
    await waitFor(() => expect(within(result).getByTestId("viewer-local-lowest")).toHaveValue(2));
    expect(within(result).getByTestId("viewer-local-highest")).toHaveValue(6);
  });

  it("runs a wizard of a viewer opened on an output with that output", async () => {
    fetchProtocolViewerRuntimePreview.mockResolvedValue(runtimePreview({
      viewerId: "pwchem.viewers.SmallMoleculesViewer",
      sections: [{label: "Docking view", fields: [], groups: [{label: "Display docking poses", fields: [
        field("displayMoleculeDock", "Display docking poses of molecule"),
      ]}]}],
      actions: [],
      wizards: {displayMoleculeDock: "pwchem.wizards.SelectElementWizard"},
    }));
    runProtocolViewerWizard.mockResolvedValueOnce({status: "done", paramUpdates: {displayMoleculeDock: "2000"}, messages: []});
    render(<ProtocolViewerDiscoveryDialog open onClose={vi.fn()} projectId={1} protocolId={7}
      objectViewer={{viewerId: "pwchem.viewers.SmallMoleculesViewer", label: "Small molecules",
        target: {outputName: "outputSmallMolecules", itemId: null}}} />);
    fireEvent.click(await screen.findByRole("button", {name: "Wizard for Display docking poses of molecule"}));
    await waitFor(() => expect(runProtocolViewerWizard).toHaveBeenCalledWith("1", "7", expect.objectContaining({
      paramName: "displayMoleculeDock", target: {outputName: "outputSmallMolecules", itemId: null}})));
    await waitFor(() => expect(screen.getByTestId("viewer-local-displayMoleculeDock")).toHaveValue("2000"));
  });

  it("sends the current form values with the action and renders plots, tables and text", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [
      {kind: "plot", title: "Similarity", mediaType: "image/png", data: "iVBORw0KGgo="},
      {kind: "table", title: "Sizes", message: "", header: ["class", "size"], rows: [[1, 10]], truncated: false},
      {kind: "text", title: "Hierarchy", files: [{name: "h.txt", path: "Runs/h.txt", content: "1 -> 2", truncated: false, missing: false}]},
      {kind: "unsupported", viewClass: "ChimeraView", reason: "desktop_command", detail: ""},
    ], {messages: [{level: "warning", title: "", text: "Level 4 only"}]}));
    const result = await form();
    fireEvent.mouseDown(within(result).getByRole("combobox", {name: "Level to visualize"}));
    fireEvent.click(await screen.findByRole("option", {name: "selection"}));
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));

    const results = await screen.findByTestId("protocol-viewer-action-results");
    expect(runProtocolViewerAction).toHaveBeenCalledWith(
      "1", "7", viewerId, "showConvergence",
      {doShowLastLevel: 1, classesToShow: 0}, expect.objectContaining({signal: expect.any(AbortSignal)}));
    expect(within(results).getByRole("img", {name: "Similarity"})).toHaveAttribute("src", "data:image/png;base64,iVBORw0KGgo=");
    expect(within(results).getByRole("cell", {name: "10"})).toBeInTheDocument();
    expect(within(results).getByText("1 -> 2")).toBeInTheDocument();
    expect(within(results).getByText(/Opens an external desktop program/)).toBeInTheDocument();
    expect(within(results).getByText("Level 4 only")).toBeInTheDocument();
  });

  it("opens a single file result in the metadata viewer on the requested block", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [{
      kind: "data", viewClass: "DataView", title: "level_classes.xmd", format: "metadata",
      table: "info", index: null, viewParams: {}, output: null,
      path: "Runs/000115/extra/level_classes.xmd", fileToken: "vf.abc.def",
    }]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));
    expect(await screen.findByTestId("analyze-output-dialog"))
      .toHaveTextContent("7|vf.abc.def|info@level_classes.xmd||info");
  });

  it("opens stored outputs, also from other protocols, with the output viewers", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("classesToShow", [
      {kind: "data", viewClass: "ObjectView", title: "movies", format: "metadata", table: null, index: null,
        viewParams: {}, output: {protocolId: 2, outputName: "outputMovies", className: "SetOfMovies"},
        path: null, fileToken: null},
      {kind: "data", viewClass: "ClassesView", title: "classes.sqlite", format: "metadata", table: null, index: null,
        viewParams: {}, output: null, path: "Runs/classes.sqlite", fileToken: "vf.x.y"},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show What to show"}));
    const results = await screen.findByTestId("protocol-viewer-action-results");
    expect(screen.queryByTestId("analyze-output-dialog")).not.toBeInTheDocument();
    fireEvent.click(within(results).getAllByRole("button", {name: "Open"})[0]);
    expect(screen.getByTestId("analyze-output-dialog")).toHaveTextContent("2|outputMovies|outputMovies|SetOfMovies|");
    fireEvent.click(within(results).getAllByRole("button", {name: "Open"})[1]);
    expect(screen.getByTestId("analyze-output-dialog")).toHaveTextContent("7|vf.x.y|classes.sqlite|SetOfClasses2D|");
  });

  it("keeps viewer messages in the form instead of opening a result window", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("classesToShow", [
      {kind: "message", level: "info", title: "Info message", text: "There are no discarded CTFs"},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show What to show"}));
    expect(await screen.findByText("There are no discarded CTFs")).toBeInTheDocument();
    expect(screen.queryByTestId("protocol-viewer-action-results")).not.toBeInTheDocument();
  });

  it("opens other results in a window in front of the form and closes it on request", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [
      {kind: "plot", title: "Similarity", mediaType: "image/png", data: "iVBORw0KGgo="},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));
    expect(await screen.findByTestId("protocol-viewer-action-results")).toBeInTheDocument();
    expect(screen.getByText("Result · Visualize convergence")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Close result"}));
    await waitFor(() => expect(screen.queryByTestId("protocol-viewer-action-results")).not.toBeInTheDocument());
    expect(screen.getByTestId("protocol-viewer-runtime-preview")).toBeInTheDocument();
  });

  it("draws the curves given to the FSC viewer with the web's interactive FSC viewer", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [
      {kind: "fsc", title: "FSC", threshold: 0.5, truncated: false, rows: [
        {label: "iter 25", resolution: 3.9, x: [0, 0.1, 0.2, 0.3], y: [1, 0.8, 0.1, 0]},
        {label: "broken", resolution: null, x: [0.1, "x"], y: [0.5, 0.2]},
      ]},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));

    const window = await screen.findByTestId("protocol-viewer-action-fsc");
    expect(screen.queryByTestId("protocol-viewer-action-results")).not.toBeInTheDocument();
    expect(within(window).getByText("FSC curves")).toBeInTheDocument();
    expect(within(window).getByText("1/1 visible")).toBeInTheDocument();
    expect(within(window).getByText("Show 0.500 threshold")).toBeInTheDocument();
    expect(window.querySelectorAll("polyline")).toHaveLength(1);
    expect(screen.queryByRole("img", {name: "FSC"})).not.toBeInTheDocument();
  });

  it("shows FSC curves next to other results in the results window", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [
      {kind: "fsc", title: "FSC", threshold: 0.143, truncated: false, rows: [
        {label: "masked", resolution: 2.8, x: [0, 0.2, 0.4], y: [1, 0.5, 0]},
      ]},
      {kind: "table", title: "Sizes", message: "", header: ["class", "size"], rows: [[1, 10]], truncated: false},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));

    const results = await screen.findByTestId("protocol-viewer-action-results");
    expect(within(results).getByText("FSC curves")).toBeInTheDocument();
    expect(within(results).getByRole("cell", {name: "10"})).toBeInTheDocument();
  });

  it("offers pages the viewer opens, like a cryoSPARC job, in a new browser tab", async () => {
    const url = "http://cryosparc.local:39000/browse/P12-W3-J45";
    runProtocolViewerAction.mockResolvedValue(actionReply("classesToShow", [
      {kind: "link", url, title: url},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show What to show"}));
    const link = await screen.findByRole("link", {name: "Open in a new tab"});
    expect(link).toHaveAttribute("href", url);
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.queryByTestId("protocol-viewer-action-results")).not.toBeInTheDocument();
  });

  it("opens volumes meant for ChimeraX in the web volume viewer", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [
      {kind: "volumes", viewClass: "ChimeraView", title: "2 volumes", fileToken: "vf.v.s",
        paths: ["Runs/a.mrc", "Runs/b.mrc"], desktopProgram: null},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));
    expect(await screen.findByTestId("analyze-output-dialog"))
      .toHaveTextContent("7|vf.v.s|2 volumes|SetOfVolumes|");
  });

  it("reports ChimeraX opened on this computer and offers the web volume viewer too", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("showConvergence", [
      {kind: "volumes", viewClass: "ChimeraView", title: "sharpened.mrc", fileToken: "vf.v.s",
        paths: ["Runs/sharpened.mrc"], desktopProgram: "ChimeraX"},
    ]));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show Visualize convergence"}));
    expect(await screen.findByText("Opened in its desktop program on the server's screen.")).toBeInTheDocument();
    expect(screen.queryByTestId("analyze-output-dialog")).not.toBeInTheDocument();
    expect(screen.queryByTestId("protocol-viewer-action-results")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Show in the web volume viewer"}));
    expect(screen.getByTestId("analyze-output-dialog")).toHaveTextContent("7|vf.v.s|sharpened.mrc|SetOfVolumes|");
  });

  it("shows the viewer's own validation messages when an action fails", async () => {
    runProtocolViewerAction.mockRejectedValue(Object.assign(new Error("validation_failed"), {
      code: "validation_failed", messages: ["Select at least one level"],
    }));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show What to show"}));
    expect(await screen.findByText("Select at least one level")).toBeInTheDocument();
  });

  it("drops results that belong to a different action", async () => {
    runProtocolViewerAction.mockResolvedValue(actionReply("otherAction", []));
    const result = await form();
    fireEvent.click(within(result).getByRole("button", {name: "Show What to show"}));
    expect(await screen.findByText("The viewer answer could not be read.")).toBeInTheDocument();
  });

  it("does not show a stale form when the protocol changes", async () => {
    let resolveFirst!: (value: unknown) => void;
    fetchProtocolViewerRuntimePreview.mockReturnValueOnce(new Promise(resolve => {resolveFirst = resolve;}));
    const {rerender} = renderDialog(1, 7);
    await waitFor(() => expect(fetchProtocolViewerRuntimePreview).toHaveBeenCalledTimes(1));
    const firstSignal = fetchProtocolViewerRuntimePreview.mock.calls[0][3].signal as AbortSignal;
    fetchProtocolViewerRuntimePreview.mockResolvedValue(runtimePreview({protocolId: "8"}));
    rerender(<ProtocolViewerDiscoveryDialog open onClose={vi.fn()} projectId={1} protocolId={8} />);
    await waitFor(() => expect(firstSignal.aborted).toBe(true));
    resolveFirst(runtimePreview());
    await screen.findByTestId("protocol-viewer-runtime-preview");
    expect(fetchProtocolViewerRuntimePreview.mock.calls[fetchProtocolViewerRuntimePreview.mock.calls.length - 1].slice(0, 3)).toEqual(["1", "8", viewerId]);
  });
});
