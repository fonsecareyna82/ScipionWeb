import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const helpMocks = vi.hoisted(() => ({ askHelp: vi.fn(), getHelpChatStatus: vi.fn(), applyHelpAction: vi.fn(),
  saveReport: vi.fn(), listConversations: vi.fn(), getConversation: vi.fn(), deleteConversation: vi.fn(),
  ASSISTANT_SETTINGS_CHANGED: "scipionweb:assistant-settings-changed" }));
vi.mock("@/api/helpChat", () => helpMocks);
// The project opened from the chat goes there without reloading the page
const navigateMock = vi.hoisted(() => vi.fn());
vi.mock("react-router-dom", async (original) => ({
  ...(await original<typeof import("react-router-dom")>()), useNavigate: () => navigateMock }));
// The Plugins page's tasks: what the chat installs or uninstalls is followed there
const registerTaskMock = vi.hoisted(() => vi.fn());
const waitForTaskMock = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useProcessingPlugins", () => ({
  useOptionalProcessingPlugins: () => ({ registerTask: registerTaskMock, waitForTask: waitForTaskMock }) }));
// Our file dialog: saving picks the folder /data/out with the name it proposes
vi.mock("@/components/analyze/analyze-output-dialog", () => ({
  default: ({ outputName, protocolId, outputRaw, onClose }: any) => (
    <div data-testid="analyze-output">
      {`${protocolId}:${outputName}:${outputRaw?.pointerClass}`}
      <button type="button" onClick={onClose}>Close viewer</button>
    </div>
  ),
}));
vi.mock("@/components/files/SaveToServerDialog", () => ({
  default: ({ title, defaultFilename, save, onClose }: any) => (
    <div role="dialog" aria-label={title}>
      <span>{defaultFilename}</span>
      <button type="button" onClick={() => void save("/data/out", defaultFilename).then(onClose)}>Save here</button>
    </div>
  ),
}));

import HelpChat from "@/components/header/HelpChat";
import { onHelpChatRequest, type HelpChatRequest } from "@/utils/help_chat_actions";
import { setHelpFocus } from "@/utils/help_chat_focus";

async function openChat() {
  render(<HelpChat />);
  fireEvent.click(await screen.findByRole("button", { name: "Help chat" }));
}

function send(question: string) {
  fireEvent.change(screen.getByPlaceholderText("Write your question…"), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
}

describe("HelpChat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The chat is only there with the AI assistant
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, dailyLimit: 0 });
    window.localStorage.clear();
    setHelpFocus(null);
  });
  afterEach(() => act(() => setHelpFocus(null)));

  it("is not offered without the AI assistant, and shows once an administrator turns it on", async () => {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: false });
    render(<HelpChat />);
    await waitFor(() => expect(helpMocks.getHelpChatStatus).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Help chat" })).not.toBeInTheDocument();
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, dailyLimit: 0 });
    act(() => { window.dispatchEvent(new Event("scipionweb:assistant-settings-changed")); });
    expect(await screen.findByRole("button", { name: "Help chat" })).toBeInTheDocument();
    // Turned off again: gone, also when the window comes back to the front
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: false });
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Help chat" })).not.toBeInTheDocument());
  });

  it("asks with where the user is and shows the answer's cards", async () => {
    act(() => setHelpFocus({ projectId: 7, projectName: "Demo", protocolId: "3", protocolLabel: "motioncor" }));
    helpMocks.askHelp.mockResolvedValue({
      text: "In the parameters of motioncor:",
      cards: [
        { kind: "param", className: "ProtMotionCorr", protocolLabel: "movie alignment", name: "doseFilter",
          label: "Apply dose filter", help: "Weights each frame by its dose.", section: "Input" },
        { kind: "guide", page: "Projects", title: "Share a project", text: "Open the project menu.",
          url: "https://docs/x#share" },
      ],
    });
    await openChat();
    expect(screen.getByText("Demo · #3 motioncor")).toBeInTheDocument();
    send("dose filter");

    expect(screen.getByText("dose filter")).toBeInTheDocument();
    await screen.findByText("In the parameters of motioncor:");
    expect(helpMocks.askHelp).toHaveBeenCalledWith("dose filter", { projectId: 7, protocolId: "3" }, [], null);
    expect(screen.getByText("Apply dose filter")).toBeInTheDocument();
    expect(screen.getByText("Parameter of movie alignment · Input")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Open in the documentation/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Share a project" }));
    expect(screen.getByRole("link", { name: /Open in the documentation/ })).toHaveAttribute("href", "https://docs/x#share");
  });

  it("offers the shortcuts of a selected protocol and asks again from a listed one", async () => {
    act(() => setHelpFocus({ projectId: 7, protocolId: "3" }));
    helpMocks.askHelp.mockResolvedValueOnce({
      text: "How the protocols of this project are:",
      cards: [{ kind: "protocols", items: [{ protocolId: "5", label: "picking", status: "failed" }] }],
    }).mockResolvedValueOnce({ text: "This is why picking failed:", cards: [
      { kind: "failure", protocolId: "5", label: "picking",
        explained: { cause: { title: "Out of GPU memory", hint: "Use another GPU" }, error: { text: "OOM", line: 12, channel: "stderr" } } },
    ] });
    await openChat();
    fireEvent.click(screen.getByRole("button", { name: "How is the project going?" }));
    fireEvent.click(await screen.findByRole("button", { name: /#5\s*picking\s*failed/ }));

    await screen.findByText("Out of GPU memory");
    expect(helpMocks.askHelp).toHaveBeenLastCalledWith("Why did #5 fail?", { projectId: 7, protocolId: "3" },
      expect.any(Array), null);
    expect(screen.getByText("(line 12 of stderr)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Why did it fail?" })).toBeInTheDocument();
  });

  it("says when the help could not answer, and closes with Escape", async () => {
    helpMocks.askHelp.mockRejectedValue(new Error("The help could not answer"));
    await openChat();
    expect(screen.queryByRole("button", { name: "What comes next?" })).not.toBeInTheDocument();
    send("ctf");
    await screen.findByText("The help could not answer");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Help chat" })).not.toBeInTheDocument());
  });

  it("shows a protocol's outputs with how many items each has", async () => {
    helpMocks.askHelp.mockResolvedValue({
      text: "picking (#6) has 9,876 particles in outputParticles.",
      cards: [{ kind: "outputs", protocolId: "6", label: "picking", items: [
        { name: "outputParticles", type: "Particles", what: "particles", size: 9876 },
        { name: "outputVolume", type: "Volume", what: "", size: null },
      ] }],
    });
    await openChat();
    send("How many particles has #6");
    await screen.findByText("picking (#6) has 9,876 particles in outputParticles.");
    expect(screen.getByText("outputParticles")).toBeInTheDocument();
    expect(screen.getByText("Volume")).toBeInTheDocument();
  });

  it("answers with the AI assistant: its text formatted, what it looked at and the conversation sent", async () => {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, dailyLimit: 50, left: 12 });
    helpMocks.askHelp.mockResolvedValueOnce({
      assistant: true, left: 11, cards: [],
      text: "It ran out of **GPU memory**.\n\n- Use 100 classes\n- Or a box of 200 px",
      steps: ["Read why protocol 145 failed", "Read the stderr log of protocol 145"],
    }).mockResolvedValueOnce({ assistant: true, left: 10, cards: [], text: "Yes.", steps: [] });
    await openChat();

    await screen.findByText("Answers with AI");
    expect(screen.getByText(/12 questions left today/)).toBeInTheDocument();
    expect(screen.getByText(/never change anything without your confirmation/)).toBeInTheDocument();
    send("Why did it fail?");

    expect(await screen.findByText("GPU memory")).toBeInTheDocument();
    expect(screen.getByText("GPU memory").tagName).toBe("STRONG");
    expect(screen.getByText("Use 100 classes").tagName).toBe("LI");
    fireEvent.click(screen.getByRole("button", { name: "Looked at 2 things" }));
    expect(screen.getByText("Read the stderr log of protocol 145")).toBeInTheDocument();

    send("Is 100 enough?");
    await screen.findByText("Yes.");
    expect(helpMocks.askHelp).toHaveBeenLastCalledWith("Is 100 enough?", { projectId: null, protocolId: null }, [
      { role: "user", text: "Why did it fail?" },
      { role: "assistant", text: "It ran out of **GPU memory**.\n\n- Use 100 classes\n- Or a box of 200 px" },
    ], null);
  });

  it("never draws HTML the model writes", async () => {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, left: 5 });
    helpMocks.askHelp.mockResolvedValue({ assistant: true, cards: [], steps: [],
                                          text: "<img src=x onerror=alert(1)> done" });
    await openChat();
    await screen.findByText("Answers with AI");
    send("hi");
    expect(await screen.findByText("<img src=x onerror=alert(1)> done")).toBeInTheDocument();
    expect(document.querySelector("img[src='x']")).toBeNull();
  });

  const RELAUNCH = {
    kind: "action", action: "relaunch", projectId: 7, protocolId: "37", label: "alignPCA-2D", className: "Prot2D",
    status: "finished", mode: "restart", modes: ["restart"], reason: "Fewer classes fit the data better.",
    changes: [{ name: "numberOfClasses", label: "Number of classes", from: 50, to: 100 }],
    children: [{ protocolId: "105", label: "subset", status: "finished", active: false },
               { protocolId: "106", label: "initial model", status: "running", active: true }],
  };

  async function proposal(card: object) {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, left: 5 });
    helpMocks.askHelp.mockResolvedValue({ assistant: true, text: "Here is my proposal.", steps: [], cards: [card] });
    await openChat();
    await screen.findByText("Answers with AI");
    send("do it");
    await screen.findByText("Here is my proposal.");
  }

  it("asks which protocols to relaunch before applying a relaunch with children", async () => {
    const requests: HelpChatRequest[] = [];
    const off = onHelpChatRequest((request) => requests.push(request));
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true });
    await proposal(RELAUNCH);

    expect(screen.getByText("Restart #37 alignPCA-2D")).toBeInTheDocument();
    expect(screen.getByText("50")).toBeInTheDocument();
    expect(screen.getByText("100")).toBeInTheDocument();
    expect(screen.getByText(/2 protocols depend on it/)).toBeInTheDocument();
    expect(screen.getByText("Running now: #106.")).toBeInTheDocument();
    const apply = screen.getByRole("button", { name: "Apply" });
    expect(apply).toBeDisabled();

    fireEvent.click(screen.getByRole("radio", { name: /Only this one/ }));
    fireEvent.click(apply);
    await screen.findByText("Restart sent.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "relaunch", projectId: 7, protocolId: "37", mode: "restart", scope: "single",
      changes: { numberOfClasses: 100 },
    });
    expect(requests).toEqual([{ kind: "refresh", projectId: 7 }]);
    off();
  });

  it("does nothing when the proposal is cancelled, and offers the form", async () => {
    const requests: HelpChatRequest[] = [];
    const off = onHelpChatRequest((request) => requests.push(request));
    await proposal({ ...RELAUNCH, children: [] });
    fireEvent.click(screen.getByRole("button", { name: "Open in the form" }));
    expect(requests).toEqual([{ kind: "openProtocol", projectId: 7, protocolId: "37" }]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Cancelled: nothing was done.")).toBeInTheDocument();
    expect(helpMocks.applyHelpAction).not.toHaveBeenCalled();
    off();
  });

  it("lets a failed protocol continue or restart", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true });
    await proposal({ ...RELAUNCH, status: "failed", mode: "continue", modes: ["continue", "restart"], changes: [],
                     children: [] });
    expect(screen.getByText("Continue #37 alignPCA-2D")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Restart/ }));
    expect(screen.getByText("Restart #37 alignPCA-2D")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(
      expect.objectContaining({ mode: "restart", changes: {} })));
  });

  it("shows why an action could not be applied and lets it be tried again", async () => {
    helpMocks.applyHelpAction.mockRejectedValue(new Error("The protocol is running; it has to be stopped first"));
    await proposal({ kind: "action", action: "stop", projectId: 7, protocolId: "40", label: "picking",
                     className: "P", status: "running", reason: "" });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("The protocol is running; it has to be stopped first")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeEnabled();
  });

  it("prepares the next protocol filled in, saved and not launched, and opens its form", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "61" });
    await proposal({ kind: "action", action: "next", projectId: 7, protocolId: "31", label: "subset",
                     nextClassName: "ProtRefine", nextLabel: "3D refine", reason: "", prepare: true,
                     links: [{ param: "inputParticles", label: "Input particles", protocolId: "31",
                               output: "outputParticles", type: "SetOfParticles" }],
                     changes: [{ name: "maskDiameter", label: "Mask diameter", from: 200, to: 180 },
                               { name: "solvent", label: "Solvent", from: 0, to: 2, fromText: "none", toText: "smooth" }] });
    expect(screen.getByTestId("help-next-links")).toHaveTextContent("Input particles: #31 outputParticles");
    expect(screen.getByText("smooth")).toBeInTheDocument();
    const requests: HelpChatRequest[] = [];
    const off = onHelpChatRequest((request) => requests.push(request));
    fireEvent.click(screen.getByRole("button", { name: "Prepare it" }));
    await screen.findByText(/Protocol #61 is saved with these values, not launched/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "prepare", projectId: 7, protocolId: "31", changes: { maskDiameter: 180, solvent: 2 },
      fields: { className: "ProtRefine", inputs: [{ param: "inputParticles", protocolId: "31", output: "outputParticles" }] },
    });
    expect(requests).toContainEqual({ kind: "openProtocol", projectId: 7, protocolId: "61" });
    off();
  });

  it("opens the next protocol's form in the project page, or the project with it", async () => {
    await proposal({ kind: "action", action: "next", projectId: 7, protocolId: "22", label: "extract",
                     nextClassName: "Prot2D", nextLabel: "2D classification", reason: "" });
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, assign } });
    fireEvent.click(screen.getByRole("button", { name: "Open its form" }));
    expect(assign).toHaveBeenCalledWith("/project/load/7?newProtocol=Prot2D");
    Object.defineProperty(window, "location", { configurable: true, value: original });

    const requests: HelpChatRequest[] = [];
    const off = onHelpChatRequest((request) => requests.push(request));
    fireEvent.click(screen.getByRole("button", { name: "Open its form" }));
    expect(requests).toEqual([{ kind: "openProtocolClass", projectId: 7, className: "Prot2D" }]);
    expect(screen.getByText(/Its form is open/)).toBeInTheDocument();
    off();
  });

  it("makes a copy with the changes, without opening its form", async () => {
    const requests: HelpChatRequest[] = [];
    const off = onHelpChatRequest((request) => requests.push(request));
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "200" });
    await proposal({ kind: "action", action: "duplicate", projectId: 7, protocolId: "37", label: "alignPCA-2D",
                     className: "P", status: "finished", reason: "",
                     changes: [{ name: "numberOfClasses", label: "Number of classes", from: 50, to: 30 }] });
    expect(screen.getByText("Copy #37 alignPCA-2D")).toBeInTheDocument();
    expect(screen.getByText(/The original and what depends on it stay as they are/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make the copy" }));
    await screen.findByText("Copy #200 made, not launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "duplicate", projectId: 7, protocolId: "37",
                                                             launch: false, changes: { numberOfClasses: 30 } });
    expect(requests).toEqual([{ kind: "refresh", projectId: 7 }]);
    off();
  });

  it("deletes only after the protocol's number is written", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true });
    await proposal({ kind: "action", action: "delete", projectId: 7, protocolId: "37", label: "alignPCA-2D",
                     className: "P", status: "finished", reason: "",
                     outputs: [{ name: "outputClasses", type: "SetOfClasses2D", size: 42 }],
                     children: [{ protocolId: "105", label: "subset", status: "new" }] });
    expect(screen.getByText("Cannot be undone")).toBeInTheDocument();
    expect(screen.getByText("outputClasses: 42 items")).toBeInTheDocument();
    expect(screen.getByText(/lose their input/)).toHaveTextContent("#105");
    const remove = screen.getByRole("button", { name: "Delete" });
    expect(remove).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Write 37 to confirm"), { target: { value: "3" } });
    expect(remove).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Write 37 to confirm"), { target: { value: "37" } });
    fireEvent.click(remove);
    await screen.findByText("Deleted.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "delete", projectId: 7, protocolId: "37",
                                                             confirm: "37" });
  });

  it("says nothing about questions left when there is no limit", async () => {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, dailyLimit: 0 });
    await openChat();
    await screen.findByText("Answers with AI");
    expect(screen.queryByText(/left today/)).not.toBeInTheDocument();
  });

  const TEMPLATE_CARD = {
    kind: "action", action: "template", projectId: 7, protocolId: "22", label: "extract",
    templateId: "WH:Workflow 3D cryosparc", templateName: "Workflow 3D cryosparc",
    source: { protocolId: "22", label: "extract", output: "outputParticles" }, anchor: "8178.outputParticles",
    alternatives: ["8178.outputParticles"], reason: "",
    links: [
      { templateRef: "8178.outputParticles", templateClass: "XmippProtExtractParticles", projectRef: "22.outputParticles",
        how: "the source", projectLabel: "extract" },
      { templateRef: "7510.outputCTF", templateClass: "XmippProtCTFConsensus", projectRef: "6.outputCTF",
        how: "an earlier step of the source", projectLabel: "ctf consensus" },
    ],
    missing: [], fields: [],
    steps: [
      { id: "8268", className: "ProtCryo2D", label: "cryosparc 2D", keyStep: "2D classes", stop: true },
      { id: "8550", className: "ProtCryoSparcInitialModel", label: "initial model", keyStep: "initial model", stop: true },
      { id: "9265", className: "ProtCryoSparcNewNonUniformRefine3D", label: "NU refine", keyStep: null, stop: false },
    ],
  };

  it("adds a template from the project's particles, with the stops chosen", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, chainId: 1, created: ["150", "151", "152"],
                                                  launched: ["150", "151"], errors: [] });
    await proposal(TEMPLATE_CARD);
    expect(screen.getByText("Add Workflow 3D cryosparc from #22 extract")).toBeInTheDocument();
    expect(screen.getByText("#6")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Stop after cryosparc 2D" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Stop after NU refine" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Stop after initial model" }));
    fireEvent.click(screen.getByRole("button", { name: "Add and launch" }));
    await screen.findByText(/Added 3 protocols \(#150…#152\)\. Launched now: #150, #151/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "template", projectId: 7, protocolId: "22", launch: true, templateId: "WH:Workflow 3D cryosparc",
      fromOutput: "outputParticles", anchor: "8178.outputParticles",
      links: { "8178.outputParticles": "22.outputParticles", "7510.outputCTF": "6.outputCTF" }, stops: ["8268"],
    });
  });

  it("does not add a template while something it needs is missing", async () => {
    await proposal({ ...TEMPLATE_CARD, missing: ["7510.outputCTF"],
                     links: [{ ...TEMPLATE_CARD.links[1], projectRef: null, projectLabel: "" }] });
    expect(screen.getByText("nothing found")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add and launch" })).toBeDisabled();
  });

  it("sends a whole template's values", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, created: ["150"], launched: ["150"] });
    await proposal({ ...TEMPLATE_CARD, source: null, protocolId: "", label: "", anchor: null, links: [],
                     fields: [{ alias: "moviesPath", title: "Movies folder", value: "/data" }] });
    fireEvent.change(screen.getByLabelText("Movies folder"), { target: { value: "/data/session7" } });
    fireEvent.click(screen.getByRole("button", { name: "Add and launch" }));
    await waitFor(() => expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(expect.objectContaining({
      protocolId: "", fields: { moviesPath: "/data/session7" } })));
  });

  it("goes on with a chain after a stop", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, launched: ["152"], errors: [] });
    await proposal({ kind: "action", action: "continue", projectId: 7, chainId: 1, protocolId: "151",
                     label: "initial model", title: "Workflow 3D cryosparc from #22", reason: "",
                     next: [{ protocolId: "152", label: "3D classes", className: "P", stop: true }] });
    expect(screen.getByText("Go on after #151 initial model")).toBeInTheDocument();
    expect(screen.getByText("stops after it")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Launch them" }));
    await screen.findByText(/Launched now: #152/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "continue", projectId: 7, protocolId: "151",
                                                             chainId: 1 });
  });

  it("warns when a template adds very little from there", async () => {
    await proposal({ ...TEMPLATE_CARD, few: true, steps: [TEMPLATE_CARD.steps[0]] });
    expect(screen.getByText(/From here this template adds only 1 protocol/)).toBeInTheDocument();
  });

  it("lets a template be chosen from the options with one click", async () => {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, left: 5 });
    helpMocks.askHelp.mockResolvedValueOnce({ assistant: true, text: "These take your particles:", steps: [], cards: [
      { kind: "templates", projectId: 7, fromProtocolId: "105", fromOutput: "outputParticles", items: [
        { id: "WH:Workflow 3D cryosparc", name: "Workflow 3D cryosparc", description: "", adds: 23,
          keySteps: ["2D classes", "initial model"] },
        { id: "WH:Workflow 2D Xmipp", name: "Workflow 2D Xmipp", description: "", adds: 1, keySteps: ["2D classes"] },
      ] },
    ] }).mockResolvedValueOnce({ assistant: true, text: "Here it is.", steps: [], cards: [] });
    await openChat();
    await screen.findByText("Answers with AI");
    send("which workflows from 105?");
    expect(await screen.findByText("Adds 23 protocols · 2D classes, initial model")).toBeInTheDocument();
    expect(screen.getByText("Adds 1 protocol · 2D classes")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Use this one" })[0]);
    await screen.findByText("Here it is.");
    expect(helpMocks.askHelp).toHaveBeenLastCalledWith(
      'Apply the template "Workflow 3D cryosparc" (WH:Workflow 3D cryosparc) from protocol #105 (outputParticles)',
      { projectId: null, protocolId: null }, expect.any(Array), null);
  });

  it("adds a template without launching it, and starts it later", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, chainId: 1, created: ["150", "151"], launched: [] });
    await proposal(TEMPLATE_CARD);
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await screen.findByText(/Added 2 protocols .*Nothing launched now\. Ask me to start it/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(expect.objectContaining({ action: "template", launch: false }));
  });

  it("starts a chain that was only added", async () => {
    await proposal({ kind: "action", action: "continue", projectId: 7, chainId: 1, protocolId: "", label: "",
                     title: "Workflow 3D cryosparc from #22", reason: "",
                     next: [{ protocolId: "150", label: "2D", className: "P", stop: true }] });
    expect(screen.getByText("Start the chain")).toBeInTheDocument();
  });

  it("says which part of the documentation a result comes from", async () => {
    helpMocks.askHelp.mockResolvedValue({ text: "In the documentation:", cards: [
      { kind: "guide", area: "installation", page: "Several machines", title: "Join a node", text: "Run node join.",
        url: "https://docs/installation/multinode/#join-a-node" },
    ] });
    await openChat();
    send("how do I add a node");
    expect(await screen.findByText("Installation · Several machines")).toBeInTheDocument();
  });

  it("saves the processing report and its workflow file in a folder of the server", async () => {
    helpMocks.saveReport.mockResolvedValue({ path: "/data/out/x" });
    await proposal({ kind: "report", projectId: 7, protocolId: "37", project: "SPA", protocols: 25 });
    expect(screen.getByText("Processing report of SPA up to #37")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save PDF" }));
    expect(screen.getByRole("dialog", { name: "Save the report" })).toHaveTextContent("SPA_up_to_37_report.pdf");
    fireEvent.click(screen.getByRole("button", { name: "Save here" }));
    await waitFor(() => expect(helpMocks.saveReport).toHaveBeenCalledWith({
      projectId: 7, format: "pdf", protocolId: "37", directoryPath: "/data/out", filename: "SPA_up_to_37_report.pdf" }));
    fireEvent.click(screen.getByRole("button", { name: "Save workflow file" }));
    fireEvent.click(screen.getByRole("button", { name: "Save here" }));
    await waitFor(() => expect(helpMocks.saveReport).toHaveBeenLastCalledWith({
      projectId: 7, format: "workflow", protocolId: "37", directoryPath: "/data/out",
      filename: "SPA_up_to_37_workflow.json" }));
  });

  it("shows protocols side by side", async () => {
    await proposal({ kind: "comparison", projectId: 7, same: 9, inputs: {},
      protocols: [{ protocolId: "10", label: "cryolo", protocol: "cryolo picking", className: "P", status: "finished", minutes: 4.5 },
                  { protocolId: "16", label: "cryolo", protocol: "cryolo picking", className: "P", status: "finished", minutes: null }],
      parameters: [{ name: "conservPickVar", label: "Confidence threshold", section: "Input", values: { "10": "0.3", "16": "0.4" } }],
      outputs: [{ output: "outputCoordinates (SetOfCoordinates)", sizes: { "10": 3487, "16": 3885 } },
                { output: "boxsize (Integer)", sizes: { "10": null, "16": null } }] });
    const table = screen.getByTestId("help-comparison");
    expect(table).toHaveTextContent("Confidence threshold");
    expect(table).toHaveTextContent("0.3");
    expect(table).toHaveTextContent(/3[,.]?885/);
    expect(table).toHaveTextContent("finished · 4.5 min");
    expect(table).not.toHaveTextContent("boxsize");
    expect(table).toHaveTextContent("9 other parameters are the same");
  });

  it("makes a subset by values with the name chosen", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, kept: 9, total: 12 });
    await proposal({ kind: "action", action: "subset", projectId: 7, protocolId: "5", label: "ctffind",
                     outputName: "outputCTF", table: "objects", makes: "CTFModel", actions: ["CTFModel"],
                     conditions: [{ column: "_resolution", op: "<", value: "3.4" }], total: 12, kept: 9, removed: 3,
                     examples: [], name: "subset of outputCTF", reason: "" });
    expect(screen.getByText("Keeps 9 of 12")).toBeInTheDocument();
    expect(screen.getByText("_resolution < 3.4")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Name of the subset"), { target: { value: "good CTFs" } });
    fireEvent.click(screen.getByRole("button", { name: "Create subset" }));
    await screen.findByText("Subset made: it keeps 9 of 12.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "subset", projectId: 7, protocolId: "5", outputName: "outputCTF", table: "objects",
      conditions: [{ column: "_resolution", op: "<", value: "3.4" }], makes: "CTFModel", name: "good CTFs" });
  });

  it("goes on with the same conversation, lists the earlier ones and shows their cards without acting", async () => {
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, left: 5 });
    helpMocks.askHelp.mockResolvedValueOnce({ assistant: true, text: "First.", steps: [], cards: [], conversationId: 41 })
      .mockResolvedValueOnce({ assistant: true, text: "Second.", steps: [], cards: [], conversationId: 41 });
    await openChat();
    await screen.findByText("Answers with AI");
    send("one");
    await screen.findByText("First.");
    send("two");
    await screen.findByText("Second.");
    expect(helpMocks.askHelp).toHaveBeenLastCalledWith("two", expect.anything(), expect.any(Array), 41);
    expect(window.localStorage.getItem("scipionweb.helpChat.conversation")).toBe("41");

    helpMocks.listConversations.mockResolvedValue({ conversations: [
      { id: 41, title: "one", projectId: 7, project: "SPA", messages: 4, createdAt: "2026-11-27T10:00:00Z",
        updatedAt: "2026-11-27T10:05:00Z" },
      { id: 30, title: "Why did #145 fail?", projectId: null, project: null, messages: 2,
        createdAt: "2026-11-20T10:00:00Z", updatedAt: "2026-11-20T10:00:00Z" }] });
    helpMocks.getConversation.mockResolvedValue({ id: 30, title: "Why did #145 fail?", projectId: null, messages: [
      { role: "user", text: "Relaunch #37 with 100 classes", answer: null },
      { role: "assistant", text: "Here it is.", answer: { assistant: true, text: "Here it is.", steps: [], cards: [
        { kind: "action", action: "stop", projectId: 7, protocolId: "40", label: "picking", className: "P",
          status: "running", reason: "" }] } }] });
    fireEvent.click(screen.getByRole("button", { name: "Earlier conversations" }));
    const list = await screen.findByTestId("help-history");
    expect(list).toHaveTextContent("Why did #145 fail?");
    expect(list).toHaveTextContent("2 questions");
    fireEvent.click(screen.getByText("Why did #145 fail?"));
    await screen.findByText("Here it is.");
    expect(screen.getByText("Relaunch #37 with 100 classes")).toBeInTheDocument();
    // The card shows what was proposed, but cannot be applied any more
    expect(screen.getByText("Stop #40 picking")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(screen.getByText(/From an earlier conversation/)).toBeInTheDocument();
    expect(window.localStorage.getItem("scipionweb.helpChat.conversation")).toBe("30");

    fireEvent.click(screen.getByRole("button", { name: "New conversation" }));
    expect(screen.queryByText("Here it is.")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("scipionweb.helpChat.conversation")).toBeNull();
  });

  it("opens again the conversation that was open before a reload, and deletes one", async () => {
    window.localStorage.setItem("scipionweb.helpChat.conversation", "30");
    helpMocks.getConversation.mockResolvedValue({ id: 30, title: "t", projectId: null, messages: [
      { role: "user", text: "Earlier question", answer: null },
      { role: "assistant", text: "Earlier answer.", answer: { text: "Earlier answer.", cards: [] } }] });
    await openChat();
    expect(await screen.findByText("Earlier answer.")).toBeInTheDocument();

    helpMocks.listConversations.mockResolvedValue({ conversations: [{ id: 30, title: "t", projectId: null,
      project: null, messages: 2, createdAt: "2026-11-27T10:00:00Z", updatedAt: "2026-11-27T10:00:00Z" }] });
    helpMocks.deleteConversation.mockResolvedValue(undefined);
    fireEvent.click(screen.getByRole("button", { name: "Earlier conversations" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete t" }));
    await waitFor(() => expect(helpMocks.deleteConversation).toHaveBeenCalledWith(30));
    expect(await screen.findByText("No conversations yet.")).toBeInTheDocument();
    expect(window.localStorage.getItem("scipionweb.helpChat.conversation")).toBeNull();
  });

  it("guides a new user step by step with the project's progress", async () => {
    act(() => setHelpFocus({ projectId: 7, projectName: "Demo" }));
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, dailyLimit: 0 });
    const card = {
      kind: "tutorial", projectId: 7, road: "spa", title: "Single particle", current: "micrographs",
      stages: [
        { key: "movies", title: "Import the movies", state: "done", items: 30,
          protocols: [{ id: "2", label: "import movies", status: "finished" }] },
        { key: "micrographs", title: "Align the movies", state: "running", items: null,
          protocols: [{ id: "3", label: "movie alignment", status: "running" }] },
        { key: "ctf", title: "Estimate the CTF", state: "pending", items: null, protocols: [] },
      ],
    };
    helpMocks.askHelp.mockResolvedValueOnce({ text: "The movies are aligning.", cards: [card], assistant: true,
                                              steps: [], conversationId: 4, mode: "tutor" })
      .mockResolvedValueOnce({ text: "Wait a bit.", cards: [card], assistant: true, steps: [], conversationId: 4,
                               mode: "tutor" });
    const requests: HelpChatRequest[] = [];
    const stop = onHelpChatRequest((request) => requests.push(request));
    await openChat();
    fireEvent.click(await screen.findByRole("button", { name: /Guide me step by step/ }));

    await screen.findByText("The movies are aligning.");
    expect(helpMocks.askHelp).toHaveBeenCalledWith("Guide me step by step", { projectId: 7, protocolId: null }, [],
                                                   null, "tutor");
    expect(screen.getByText("Tutor")).toBeInTheDocument();
    expect(screen.getByText("Single particle · 1 of 3 steps")).toBeInTheDocument();
    expect(screen.getByText("Align the movies")).toBeInTheDocument();
    expect(screen.getByText(/30 items/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "#3" }));
    expect(requests).toEqual([{ kind: "openProtocol", projectId: 7, protocolId: "3" }]);

    // It goes on in the same conversation; only the newest progress stays open
    fireEvent.click(screen.getByRole("button", { name: "What do I do now?" }));
    await screen.findByText("Wait a bit.");
    expect(helpMocks.askHelp).toHaveBeenLastCalledWith("What do I do now?", { projectId: 7, protocolId: null },
                                                       expect.any(Array), 4, "tutor");
    expect(screen.getAllByTestId("help-tutorial")).toHaveLength(2);
    expect(screen.getByText("Now: Align the movies")).toBeInTheDocument();
    stop();
  });

  it("copies and launches when the user asked to launch it", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "200", started: true });
    await proposal({ kind: "action", action: "duplicate", projectId: 7, protocolId: "37", label: "2D",
                     className: "P", status: "finished", reason: "", changes: [], launch: true });
    expect(screen.getByLabelText("Launch the copy when it is made")).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Copy and launch" }));
    await screen.findByText("Copy #200 made and launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(expect.objectContaining({ action: "duplicate", launch: true }));
  });

  const SUBWORKFLOW = { kind: "action", projectId: 7, protocolId: "22", label: "extract", className: "P",
                        status: "finished", reason: "",
                        protocols: [
                          { protocolId: "22", label: "extract", status: "finished",
                            outputs: [{ name: "outputParticles", type: "SetOfParticles", size: 3445 }] },
                          { protocolId: "37", label: "2D", status: "finished", outputs: [] },
                          { protocolId: "105", label: "subset", status: "saved", outputs: [] }] };

  it("deletes a subworkflow only after writing how many protocols go", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, protocols: 3 });
    await proposal({ ...SUBWORKFLOW, action: "deletefrom" });
    expect(screen.getByText("Delete #22 extract and the 2 after it")).toBeInTheDocument();
    expect(screen.getByText(/outputParticles: 3\D?445 items/)).toBeInTheDocument();
    expect(screen.getByText("1 result lost.")).toBeInTheDocument();
    const remove = screen.getByRole("button", { name: "Delete them" });
    fireEvent.change(screen.getByLabelText("Write 3 to confirm"), { target: { value: "22" } });
    expect(remove).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Write 3 to confirm"), { target: { value: "3" } });
    fireEvent.click(remove);
    await screen.findByText("3 protocols deleted.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "deletefrom", projectId: 7, protocolId: "22",
                                                             protocolIds: ["22", "37", "105"], confirm: "3" });
  });

  it("copies a subworkflow, launched if ticked, and resets one", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, protocols: 3, newProtocolId: "300", started: true });
    await proposal({ ...SUBWORKFLOW, action: "copyworkflow" });
    expect(screen.queryByText(/result.* lost/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Launch the copies when they are made"));
    fireEvent.click(screen.getByRole("button", { name: "Copy and launch" }));
    await screen.findByText("3 copies made, starting at #300, and launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "copyworkflow", projectId: 7, protocolId: "22",
                                                             protocolIds: ["22", "37", "105"], launch: true });
  });

  it("resets a subworkflow", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, protocols: 3 });
    await proposal({ ...SUBWORKFLOW, action: "reset" });
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    await screen.findByText("3 protocols reset.");
  });

  it("adds a tag, made if new, to the protocols without it", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, tag: "to check", newTag: true, tagged: ["5"] });
    await proposal({ kind: "action", action: "tag", projectId: 7, protocolId: "5", label: "ctf", tag: "to check",
                     newTag: true, color: null, reason: "",
                     protocols: [{ protocolId: "5", label: "ctf", already: false },
                                 { protocolId: "6", label: "pick", already: true }] });
    expect(screen.getByText(/it is created/)).toBeInTheDocument();
    expect(screen.getByText(/already has it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add the tag" }));
    await screen.findByText("Tag added to #5.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "tag", projectId: 7, protocolId: "5",
                                                             tag: "to check", protocolIds: ["5"] });
  });

  it("takes a tag off the protocols that have it", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, tag: "to check", untagged: ["5"] });
    await proposal({ kind: "action", action: "untag", projectId: 7, protocolId: "5", label: "ctf", tag: "to check",
                     newTag: false, color: "#0a0", reason: "",
                     protocols: [{ protocolId: "5", label: "ctf", already: true },
                                 { protocolId: "6", label: "pick", already: false }] });
    expect(screen.getByText(/Take off the tag/)).toBeInTheDocument();
    expect(screen.getByText(/does not have it/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Take it off" }));
    await screen.findByText("Tag taken off #5.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "untag", projectId: 7, protocolId: "5",
                                                             tag: "to check", protocolIds: ["5"] });
  });

  it("renames a protocol, showing before and after", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, name: "ctffind" });
    await proposal({ kind: "action", action: "rename", projectId: 7, protocolId: "5", label: "ctffind",
                     className: "P", status: "finished", reason: "",
                     changes: [{ field: "comment", from: "old note", to: "old note\nthick ice" }] });
    expect(screen.getByText("Change the comment of #5 ctffind")).toBeInTheDocument();
    expect(screen.getByText("old note")).toHaveClass("line-through");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await screen.findByText("Done.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "rename", projectId: 7, protocolId: "5",
      renames: [{ field: "comment", to: "old note\nthick ice" }] });
  });

  it("schedules a protocol to start when others finish", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, waitFor: ["30"] });
    await proposal({ kind: "action", action: "schedule", projectId: 7, protocolId: "37", label: "2D",
                     className: "P", status: "saved", reason: "",
                     waitFor: [{ protocolId: "30", label: "ctf", status: "running", done: false }] });
    expect(screen.getByText("Start #37 2D when these finish")).toBeInTheDocument();
    expect(screen.getByText(/It waits as scheduled/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Schedule it" }));
    await screen.findByText("Scheduled.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "schedule", projectId: 7, protocolId: "37",
                                                             protocolIds: ["30"] });
  });
  it("relaunches several protocols, asking about the ones depending on them", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, done: ["30"], failed: [{ protocolId: "31", error: "busy" }] });
    await proposal({ kind: "action", action: "relaunchmany", projectId: 7, protocolId: "30", label: "ctf",
                     canContinue: true, needsScope: true, reason: "",
                     items: [{ protocolId: "30", label: "ctf", status: "failed", skip: null, mode: "continue", children: ["40"] },
                             { protocolId: "31", label: "pick", status: "finished", skip: null, mode: "restart", children: [] },
                             { protocolId: "32", label: "2D", status: "running", skip: "running: stop it first" }] });
    expect(screen.getByText("Relaunch 2 protocols")).toBeInTheDocument();
    expect(screen.getByText(/left out: running/)).toBeInTheDocument();
    const relaunch = screen.getByRole("button", { name: "Relaunch them" });
    expect(relaunch).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Restart them all from scratch/));
    fireEvent.click(screen.getByLabelText(/Each with its whole workflow/));
    fireEvent.click(relaunch);
    await screen.findByText(/Sent: #30\. Not done: #31 \(busy\)/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "relaunchmany", projectId: 7, protocolId: "30",
                                                             protocolIds: ["30", "31"], mode: "restart", scope: "all" });
  });

  it("stops several protocols", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, done: ["30", "31"], failed: [] });
    await proposal({ kind: "action", action: "stopmany", projectId: 7, protocolId: "30", label: "ctf",
                     canContinue: false, needsScope: false, reason: "",
                     items: [{ protocolId: "30", label: "ctf", status: "running", skip: null },
                             { protocolId: "31", label: "pick", status: "running", skip: null }] });
    fireEvent.click(screen.getByRole("button", { name: "Stop them" }));
    await screen.findByText("Stopped: #30, #31.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "stopmany", projectId: 7, protocolId: "30",
                                                             protocolIds: ["30", "31"] });
  });
  it("centres the graph on the protocol it found, and again from the button", async () => {
    const requests: HelpChatRequest[] = [];
    const off = onHelpChatRequest((request) => requests.push(request));
    await proposal({ kind: "focus", projectId: 7, protocolId: "45", label: "ctffind" });
    const focus = { kind: "focusProtocol", projectId: 7, protocolId: "45" };
    expect(requests).toEqual([focus]);
    fireEvent.click(screen.getByRole("button", { name: "Show #45 ctffind in the graph" }));
    expect(requests).toEqual([focus, focus]);
    off();
  });
  it("opens the output it was asked to show in the web's viewer, and again from the button", async () => {
    await proposal({ kind: "viewOutput", projectId: 7, protocolId: "219", label: "import atomic structure",
                     outputName: "outputPdb", className: "AtomStruct" });
    expect(await screen.findByTestId("analyze-output")).toHaveTextContent("219:outputPdb:AtomStruct");
    fireEvent.click(screen.getByRole("button", { name: "Close viewer" }));
    expect(screen.queryByTestId("analyze-output")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open outputPdb of #219" }));
    expect(await screen.findByTestId("analyze-output")).toBeInTheDocument();
  });
  it("makes a new project with its import and opens it", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, projectId: 55, newProtocolId: "2" });
    await proposal({ kind: "action", action: "newproject", projectId: 0, protocolId: "", label: "Krios 27",
                     name: "Krios 27", folder: "/data/krios/27", importClass: "ProtImportMovies", importTitle: "import movies",
                     pattern: "*.tiff", count: 3445, capped: false, examples: ["a.tiff"],
                     values: [{ name: "samplingRate", label: "Pixel size (Å)", value: 0.83 }],
                     missing: ["Voltage (kV)"], gainFile: null, streaming: true, reason: "" });
    expect(screen.getByText("New project “Krios 27”")).toBeInTheDocument();
    expect(screen.getByText(/fill in Voltage \(kV\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make the project" }));
    await screen.findByText("Made: opening it…");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "newproject", projectId: 0, protocolId: "",
      name: "Krios 27", fields: { data: "ProtImportMovies", folder: "/data/krios/27", pattern: "*.tiff",
                                  streaming: true, gainFile: "", samplingRate: 0.83 } });
    expect(assign).toHaveBeenCalledWith("/project/load/55?protocol=2&form=1");
    vi.unstubAllGlobals();
  });

  it("makes an empty project when only its name was said", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, projectId: 57, newProtocolId: null });
    await proposal({ kind: "action", action: "newproject", projectId: 0, protocolId: "", label: "Test-Krios 27",
                     name: "Test-Krios 27", importClass: null, importTitle: null, folder: null, pattern: null,
                     count: null, capped: false, examples: [], values: [], missing: [], gainFile: null,
                     streaming: false, reason: "" });
    expect(screen.getByText("An empty project: it opens once made.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make the project" }));
    await screen.findByText("Made: opening it…");
    expect(assign).toHaveBeenCalledWith("/project/load/57");
    vi.unstubAllGlobals();
  });

  it("makes a new project with a workflow, launched up to the ticked stops", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, projectId: 58, created: ["1", "2", "3"], launched: ["1", "2"],
                                                  errors: [] });
    await proposal({ kind: "action", action: "newproject", projectId: 0, protocolId: "", label: "Krios", name: "Krios",
                     folder: "/data/krios", importClass: "ProtImportMovies", importTitle: "import movies",
                     pattern: "*.tiff", count: 12, capped: false, examples: [],
                     values: [{ name: "samplingRate", label: "Pixel size (Å)", value: 0.83 }], missing: [],
                     gainFile: null, streaming: true, reason: "",
                     workflow: { templateId: "WH:SPA", templateName: "SPA streaming", importId: "1", streaming: null,
                                 kept: [{ name: "voltage", label: "Voltage (kV)", value: "300" }],
                                 steps: [{ id: "1", className: "ProtImportMovies", label: "import", keyStep: null, stop: false },
                                         { id: "3", className: "ProtCryo2D", label: "2D", keyStep: "2D classes", stop: true }] } });
    expect(screen.getByText("New project “Krios” with SPA streaming")).toBeInTheDocument();
    expect(screen.getByText("As the template has it")).toBeInTheDocument();
    expect(screen.getByText("300")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Make and launch" }));
    await screen.findByText("Made: opening it…");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "newproject", projectId: 0, protocolId: "",
      name: "Krios", stops: ["3"], fields: { templateId: "WH:SPA", data: "ProtImportMovies", folder: "/data/krios",
                                             pattern: "*.tiff", gainFile: "", samplingRate: 0.83 } });
    expect(assign).toHaveBeenCalledWith("/project/load/58");
    vi.unstubAllGlobals();
  });

  it("says where each value of the import comes from: said, or read from the microscope's metadata", async () => {
    await proposal({ kind: "action", action: "newproject", projectId: 0, protocolId: "", label: "Krios", name: "Krios",
                     folder: "/data/krios", importClass: "ProtImportMovies", importTitle: "import movies",
                     pattern: "*.tif", count: 12, capped: false, examples: [],
                     values: [{ name: "samplingRate", label: "Pixel size (Å)", value: 0.83, source: "read" },
                              { name: "voltage", label: "Voltage (kV)", value: 200, source: "said" },
                              { name: "dosePerFrame", label: "Dose per frame (e/Å²)", value: 0.875, source: "derived" }],
                     missing: [], gainFile: "/data/krios/gain.gain", gainSource: "read", streaming: false, reason: "",
                     metadata: { found: true, file: "movie_0001.tif.mdoc", format: "SerialEM MDOC", camera: "K3",
                                 detector: null, warnings: ["ExposureDose is zero and was not used as the total dose."] },
                     workflow: { templateId: "WH:SPA", templateName: "SPA streaming", importId: "1", streaming: null,
                                 kept: [], steps: [{ id: "1", className: "ProtImportMovies", label: "import", keyStep: null, stop: true }] } });
    expect(screen.getByText("0.83").closest("dd")).toHaveTextContent("(read from the metadata)");
    expect(screen.getByText("200").closest("dd")).toHaveTextContent("(as you said)");
    expect(screen.getByText("0.875").closest("dd")).toHaveTextContent("(worked out from the metadata)");
    const note = screen.getByTestId("import-metadata");
    expect(note).toHaveTextContent("Read from movie_0001.tif.mdoc (SerialEM MDOC, K3)");
    expect(note).toHaveTextContent("ExposureDose is zero");
    expect(screen.getByRole("button", { name: "Make and launch" })).toBeEnabled();
  });

  it("does not launch a workflow whose import lacks a value no one gives", async () => {
    await proposal({ kind: "action", action: "newproject", projectId: 0, protocolId: "", label: "Krios", name: "Krios",
                     folder: "/data/krios", importClass: "ProtImportMovies", importTitle: "import movies",
                     pattern: "*.tif", count: 12, capped: false, examples: [], values: [],
                     missing: ["Pixel size (Å)"], gainFile: null, streaming: false, reason: "",
                     metadata: { found: false },
                     workflow: { templateId: "WH:SPA", templateName: "SPA streaming", importId: "1", streaming: null,
                                 kept: [], steps: [{ id: "1", className: "ProtImportMovies", label: "import", keyStep: null, stop: true }] } });
    expect(screen.getByTestId("import-metadata")).toHaveTextContent("No microscope metadata");
    expect(screen.getByRole("alert")).toHaveTextContent("cannot be launched without the pixel size (Å)");
    expect(screen.getByRole("button", { name: "Make and launch" })).toBeDisabled();
    expect(helpMocks.applyHelpAction).not.toHaveBeenCalled();
  });

  it("watches a stream", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, until: "2026-11-28T10:00:00+00:00" });
    await proposal({ kind: "action", action: "watch", projectId: 7, protocolId: "", label: "Krios 27", hours: 24,
                     reason: "", watched: ["Protocols that fail"],
                     now: { acquisition: "active", items: 500, unit: "movies", micrographs: 60, resolution: 3.42 } });
    expect(screen.getByText("Watch Krios 27 for 24 h")).toBeInTheDocument();
    expect(screen.getByText(/CTF 3.4 Å/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Watch it" }));
    await screen.findByText(/Watching until/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "watch", projectId: 7, protocolId: "", hours: 24 });
  });

  it("imports more data into the project, launched when it can run", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "61", started: true });
    await proposal({ kind: "action", action: "addimport", projectId: 7, protocolId: "", label: "Workflow_2D",
                     name: "Workflow_2D", importClass: "ProtImportMovies", importTitle: "import movies",
                     folder: "/data/session2", pattern: "*.tiff", count: 1200, capped: false, examples: ["a.tiff"],
                     values: [{ name: "samplingRate", label: "Pixel size (Å)", value: 0.83 }], missing: [],
                     gainFile: null, streaming: false, launchable: true, reason: "" });
    expect(screen.getByText("Import into Workflow_2D")).toBeInTheDocument();
    expect(screen.getByText("Import into Workflow_2D").closest("[data-testid=help-action]")).toHaveTextContent(/1.?200 found/);
    fireEvent.click(screen.getByRole("button", { name: "Add and launch" }));
    await screen.findByText("Added as #61 and launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "addimport", projectId: 7, protocolId: "",
      fields: { data: "ProtImportMovies", folder: "/data/session2", pattern: "*.tiff", streaming: false,
                gainFile: "", samplingRate: 0.83 } });
  });

  it("offers the report of what led to the final result, or of the whole project", async () => {
    helpMocks.saveReport.mockResolvedValue({ path: "/data/out/x.pdf" });
    await proposal({ kind: "report", projectId: 7, protocolId: "", project: "Workflow_2D", protocols: 40,
                     final: ["145"], finalProtocols: 12 });
    expect(screen.getByText(/What led to the final result \(#145\): 12 protocols/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save PDF" }));
    fireEvent.click(screen.getByRole("button", { name: "Save here" }));
    await waitFor(() => expect(helpMocks.saveReport).toHaveBeenCalledWith({
      projectId: 7, format: "pdf", final: true, directoryPath: "/data/out", filename: "Workflow_2D_final_report.pdf" }));
    fireEvent.click(screen.getByLabelText(/The whole project/));
    fireEvent.click(screen.getByRole("button", { name: "Save PDF" }));
    fireEvent.click(screen.getByRole("button", { name: "Save here" }));
    await waitFor(() => expect(helpMocks.saveReport).toHaveBeenLastCalledWith({
      projectId: 7, format: "pdf", directoryPath: "/data/out", filename: "Workflow_2D_report.pdf" }));
  });

  it("relaunches in the queue the card says", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true });
    await proposal({ kind: "action", action: "relaunch", projectId: 7, protocolId: "37", label: "2D",
                     className: "Prot2D", status: "failed", mode: "restart", modes: ["restart"], changes: [],
                     children: [], reason: "",
                     queue: { name: "gpu", values: [{ name: "JOB_MEMORY", label: "Memory (MB)", value: "64000" },
                                                    { name: "JOB_TIME", label: "Time (hours)", value: "12" }] } });
    expect(screen.getByTestId("help-relaunch-queue")).toHaveTextContent(
      "In the queue gpu: Memory (MB) 64000 · Time (hours) 12");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(expect.objectContaining({
      action: "relaunch", queue: { name: "gpu", values: [{ name: "JOB_MEMORY", value: "64000" },
                                                         { name: "JOB_TIME", value: "12" }] } })));
  });

  it("marks an output as a final result", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true });
    await proposal({ kind: "action", action: "markresult", projectId: 7, protocolId: "145", label: "refine",
                     output: "outputVolume", type: "Volume", size: null, note: "final map, 3.2 Å", already: false,
                     reason: "" });
    expect(screen.getByText("Mark outputVolume of #145 refine as a final result")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mark it" }));
    await screen.findByText("Marked as a final result.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "markresult", projectId: 7, protocolId: "145",
                                                             outputName: "outputVolume",
                                                             fields: { note: "final map, 3.2 Å" } });
  });

  it("joins outputs into one set and launches it", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "61", started: true });
    await proposal({ kind: "action", action: "union", projectId: 7, protocolId: "", label: "all particles",
                     title: "all particles", type: "SetOfParticles", total: 1500, removeDuplicates: false, reason: "",
                     inputs: [{ protocolId: "45", protocolLabel: "extract", output: "outputParticles",
                                type: "SetOfParticles", size: 1000 },
                              { protocolId: "52", protocolLabel: "extract 2", output: "outputParticles",
                                type: "SetOfParticles", size: 500 }] });
    expect(screen.getByText("Join into “all particles”")).toBeInTheDocument();
    expect(screen.getByText(/all of them kept/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Join and launch" }));
    await screen.findByText("Added as #61 and launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "union", projectId: 7, protocolId: "", name: "all particles",
      fields: { inputs: [{ protocolId: "45", output: "outputParticles" }, { protocolId: "52", output: "outputParticles" }],
                removeDuplicates: false } });
  });

  it("frees the temporary files of protocols", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, protocols: ["5"], bytes: 2147483648 });
    await proposal({ kind: "action", action: "cleantmp", projectId: 7, protocolId: "5", label: "Workflow_2D",
                     reason: "", bytes: 2147483648,
                     protocols: [{ protocolId: "5", label: "2D", status: "failed", bytes: 2147483648, onScratch: true }] });
    expect(screen.getByText("Free 2.0 GB of temporary files in Workflow_2D")).toBeInTheDocument();
    expect(screen.getByText(/on the fast disk/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Free them" }));
    await screen.findByText("Freed 2.0 GB.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "cleantmp", projectId: 7, protocolId: "5",
                                                             protocolIds: ["5"] });
  });

  it("asks to be told when protocols end", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, protocols: ["137", "140"] });
    await proposal({ kind: "action", action: "alert", projectId: 7, protocolId: "137", label: "3D H", reason: "",
                     protocols: [{ protocolId: "137", label: "3D H", status: "running", already: false },
                                 { protocolId: "140", label: "refine", status: "scheduled", already: true }] });
    expect(screen.getByText("Tell me when #137 3D H, #140 refine end")).toBeInTheDocument();
    expect(screen.getByText(/you are already told/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tell me" }));
    await screen.findByText("I will tell you in the bell.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({ action: "alert", projectId: 7, protocolId: "137",
                                                             protocolIds: ["137", "140"] });
  });

  it("makes a subset of the first N items, not of the ids up to N", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, kept: 200, total: 451 });
    await proposal({ kind: "action", action: "subset", projectId: 7, protocolId: "105", label: "subset",
                     outputName: "outputParticles", table: "objects", conditions: [], makes: "Particle",
                     actions: ["Particle"], total: 451, kept: 200, removed: 251, examples: [],
                     name: "first 200", reason: "", limit: 200 });
    expect(screen.getByTestId("help-subset-limit")).toHaveTextContent("Only the first 200 in their order");
    fireEvent.click(screen.getByRole("button", { name: "Create subset" }));
    await screen.findByText("Subset made: it keeps 200 of 451.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(expect.objectContaining({
      action: "subset", conditions: [], fields: { limit: 200 } }));
  });

  it("opens the project the assistant was asked to change to, once, and again with its button", async () => {
    navigateMock.mockClear();
    helpMocks.getHelpChatStatus.mockResolvedValue({ assistant: true, left: 5 });
    helpMocks.askHelp.mockResolvedValue({ assistant: true, text: "Opening project 7.", steps: [],
                                          cards: [{ kind: "openProject", projectId: 7, name: "Workflow_2D_Xmipp" }] });
    await openChat();
    await screen.findByText("Answers with AI");
    send("cambia al proyecto 7");
    await screen.findByText("Opening project 7.");
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/project/load/7"));
    expect(navigateMock).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Open project Workflow_2D_Xmipp" }));
    expect(navigateMock).toHaveBeenCalledTimes(2);
  });

  it("shares the project with the one picked when a name matches several", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, level: "view", users: 1, groups: 1 });
    await proposal({ kind: "action", action: "share", projectId: 7, protocolId: "", label: "SPA", project: "SPA",
                     level: "work", reason: "",
                     found: [{ asked: "ana", matches: [
                               { kind: "user", id: 2, name: "Ana García", email: "ana.garcia@lab.org" },
                               { kind: "user", id: 3, name: "Ana López", email: "ana.lopez@lab.org" }] },
                             { asked: "facility", matches: [{ kind: "group", id: 10, name: "Cryo-EM facility" }] }] });
    expect(screen.getByText("Cryo-EM facility (group)")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Who is ana"), { target: { value: "user:3" } });
    fireEvent.click(screen.getByRole("radio", { name: "Only look at it" }));
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await screen.findByText(/Shared with 2 \(only look at it\)/);
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "share", projectId: 7, protocolId: "", fields: { level: "view", userIds: [3], groupIds: [10] } });
  });

  it("installs the plugins ticked, the one already installed left out", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, installing: [{ pipName: "scipion-em-topaz", taskId: "t1" }] });
    await proposal({ kind: "action", action: "installplugin", projectId: 0, protocolId: "", reason: "",
                     found: [{ asked: "relion", matches: [
                               { pipName: "scipion-em-relion", name: "relion", summary: "", version: "5.1.0", installed: true }] },
                             { asked: "picking", matches: [
                               { pipName: "scipion-em-sphire", name: "sphire", summary: "crYOLO", version: "3.2.0", installed: false },
                               { pipName: "scipion-em-topaz", name: "topaz", summary: "Topaz", version: "3.2.0", installed: false }] }] });
    expect(screen.getByLabelText("Install relion")).toBeDisabled();
    // Several to choose from: none ticked, nothing to install yet
    expect(screen.getByRole("button", { name: "Install" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Install topaz"));
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await screen.findByText("Installing 1 plugin: the Plugins page shows how it goes.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "installplugin", projectId: 0, protocolId: "", fields: { pipNames: ["scipion-em-topaz"] } });
    expect(registerTaskMock).toHaveBeenCalledWith({ taskId: "t1", pipName: "scipion-em-topaz", operation: "install" });
    fireEvent.click(screen.getByRole("button", { name: "Open the Plugins page" }));
    expect(navigateMock).toHaveBeenCalledWith("/plugins");
  });

  it("installs the plugin a protocol needs, then asks the assistant for the protocol", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, installing: [{ pipName: "scipion-em-sphire", taskId: "t3" }] });
    waitForTaskMock.mockResolvedValue({ taskId: "t3", status: "SUCCESS" });
    await proposal({ kind: "action", action: "installplugin", projectId: 0, protocolId: "", reason: "",
                     found: [{ asked: "scipion-em-sphire", matches: [
                               { pipName: "scipion-em-sphire", name: "sphire", summary: "crYOLO", version: "3.2.0", installed: false }] }],
                     then: { projectId: 7, protocolId: "25", className: "ProtCryoloPicking", label: "cryolo picking" } });
    helpMocks.askHelp.mockResolvedValue({ assistant: true, text: "Now the picking.", steps: [], cards: [] });
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await screen.findByText("Now the picking.");
    expect(waitForTaskMock).toHaveBeenCalledWith("t3");
    expect(helpMocks.askHelp.mock.calls[helpMocks.askHelp.mock.calls.length - 1][0])
      .toBe("The plugin is installed now: propose cryolo picking (ProtCryoloPicking) after protocol 25 in project 7.");
  });

  it("marks a protocol of a plugin that is not installed", async () => {
    await proposal({ kind: "protocol", className: "ProtCryoloPicking", label: "cryolo picking",
                     summary: "Picks particles with crYOLO.", help: "Picks particles with crYOLO.",
                     installed: false, plugin: "scipion-em-sphire" });
    expect(await screen.findByText("not installed yet")).toBeInTheDocument();
  });

  it("says when the installation for a protocol did not end well, without asking again", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, installing: [{ pipName: "scipion-em-sphire", taskId: "t4" }] });
    waitForTaskMock.mockResolvedValue({ taskId: "t4", status: "FAILURE" });
    await proposal({ kind: "action", action: "installplugin", projectId: 0, protocolId: "", reason: "",
                     found: [{ asked: "scipion-em-sphire", matches: [
                               { pipName: "scipion-em-sphire", name: "sphire", summary: "crYOLO", version: "3.2.0", installed: false }] }],
                     then: { projectId: 7, protocolId: "", className: "ProtCryoloPicking", label: "cryolo picking" } });
    const asked = helpMocks.askHelp.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await screen.findByText("The installation did not end well: the Plugins page shows why.");
    expect(helpMocks.askHelp.mock.calls.length).toBe(asked);
  });

  it("uninstalls a plugin only once its name is written", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, pipName: "scipion-em-gctf", taskId: "t2" });
    await proposal({ kind: "action", action: "uninstallplugin", projectId: 0, protocolId: "", pipName: "scipion-em-gctf",
                     name: "gctf", version: "3.2.0", protocols: 4, projects: 2, running: 0, dependents: [], reason: "" });
    expect(screen.getByText(/4 protocols in 2 projects use it/)).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Uninstall" });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Plugin name to confirm"), { target: { value: "gctf" } });
    fireEvent.click(button);
    await screen.findByText("Uninstalling: the Plugins page shows how it goes.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "uninstallplugin", projectId: 0, protocolId: "", fields: { pipName: "scipion-em-gctf", confirm: "gctf" } });
    expect(registerTaskMock).toHaveBeenCalledWith({ taskId: "t2", pipName: "scipion-em-gctf", operation: "uninstall" });
  });

  it("does not uninstall a plugin others need", async () => {
    await proposal({ kind: "action", action: "uninstallplugin", projectId: 0, protocolId: "", pipName: "scipion-em-relion",
                     name: "relion", version: "5.1.0", protocols: 0, projects: 0, running: 0,
                     dependents: ["scipion-em-reliontomo"], reason: "" });
    expect(screen.getByText(/These installed plugins need it: scipion-em-reliontomo/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Uninstall" })).toBeDisabled();
  });

  it("makes the classes and their particles from one card", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, kept: 12, total: 50, made: ["Class2D", "Particle"] });
    await proposal({ kind: "action", action: "subset", projectId: 7, protocolId: "31", label: "2D classes",
                     outputName: "outputClasses", table: "objects",
                     conditions: [{ column: "_size", op: ">", value: "500" }], makes: "Class2D", also: ["Particle"],
                     classItems: 48300, actions: ["Class2D", "Particle", "Averages"], total: 50, kept: 12, removed: 38,
                     examples: [], name: "good classes", reason: "" });
    expect(screen.getByText(/It makes 2 new subsets, one of each: Class2D, Particle/)).toBeInTheDocument();
    expect(screen.getByTestId("help-subset-items")).toHaveTextContent(`The kept classes hold ${(48300).toLocaleString()} items.`);
    fireEvent.click(screen.getByRole("button", { name: "Create subsets" }));
    await screen.findByText("Subsets made (Class2D, Particle): they keep 12 of 50.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith(expect.objectContaining({
      action: "subset", makes: "Class2D", alsoMakes: ["Particle"] }));
  });

  it("offers the assistant's answers as buttons, sent when clicked", async () => {
    helpMocks.askHelp.mockResolvedValueOnce({ text: "In which project?", assistant: true, steps: [],
      cards: [{ kind: "choices", options: ["In the project Workflow_2D_Xmipp", "In the project SPA"] }] })
      .mockResolvedValueOnce({ text: "Done", assistant: true, steps: [], cards: [] });
    await openChat();
    send("a circular mask of radius 60");
    fireEvent.click(await screen.findByRole("button", { name: "In the project SPA" }));
    await screen.findByText("Done");
    expect(helpMocks.askHelp.mock.calls[1][0]).toBe("In the project SPA");
    // Only under the latest answer
    expect(screen.queryByRole("button", { name: "In the project Workflow_2D_Xmipp" })).not.toBeInTheDocument();
  });

  it("adds a protocol on its own, after none", async () => {
    const requests: HelpChatRequest[] = [];
    const stop = onHelpChatRequest((request) => { requests.push(request); });
    await proposal({ kind: "action", action: "next", projectId: 7, protocolId: "", label: "",
                     nextClassName: "XmippProtCreateMask3D", nextLabel: "create 3d mask", reason: "A sphere" });
    expect(screen.getByText("Add create 3d mask")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open its form" }));
    expect(await screen.findByText("Its form is open: fill it in and launch it.")).toBeInTheDocument();
    expect(requests).toEqual([{ kind: "openProtocolClass", projectId: 7, className: "XmippProtCreateMask3D" }]);
    stop();
  });

  it("adds a custom operation made from nothing, with its pixel size", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "62", started: true });
    await proposal({ kind: "action", action: "custom", projectId: 7, protocolId: "", label: "Sphere", title: "Sphere",
                     operation: "A spherical mask of radius 40 px.", script: "pass\n", lines: 1, reason: "",
                     inputs: [], samplingRate: 0.7 });
    expect(screen.getByText("No inputs: it is made from nothing")).toBeInTheDocument();
    expect(screen.getByText("0.7 Å/px")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add and launch" }));
    await screen.findByText("Added as #62 and launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "custom", projectId: 7, protocolId: "", name: "Sphere",
      fields: { operation: "A spherical mask of radius 40 px.", script: "pass\n", inputs: [], samplingRate: 0.7 } });
  });

  it("adds and launches a custom operation, its script shown on demand", async () => {
    helpMocks.applyHelpAction.mockResolvedValue({ ok: true, newProtocolId: "61", started: true });
    await proposal({ kind: "action", action: "custom", projectId: 7, protocolId: "", label: "Negated map",
                     title: "Negated map", operation: "Negates the map of #45.", script: "print('hi')\n", lines: 1,
                     reason: "", inputs: [{ protocolId: "45", protocolLabel: "refine", output: "outputVolume",
                                            type: "Volume", size: null }] });
    expect(screen.getByText("Custom operation “Negated map”")).toBeInTheDocument();
    expect(screen.queryByTestId("help-custom-script")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show the script (1 lines)" }));
    expect(screen.getByTestId("help-custom-script")).toHaveTextContent("print('hi')");
    fireEvent.click(screen.getByRole("button", { name: "Add and launch" }));
    await screen.findByText("Added as #61 and launched.");
    expect(helpMocks.applyHelpAction).toHaveBeenCalledWith({
      action: "custom", projectId: 7, protocolId: "", name: "Negated map",
      fields: { operation: "Negates the map of #45.", script: "print('hi')\n",
                inputs: [{ protocolId: "45", output: "outputVolume" }] } });
  });
});
