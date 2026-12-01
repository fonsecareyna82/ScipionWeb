import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import ImportProjectDialog, { describeImportProgress } from "../../projects/ImportProjectDialog";
import toast from "react-hot-toast";

vi.mock("react-hot-toast", () => ({
  default: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

const progressMocks = vi.hoisted(() => ({ fetchProjectImportProgress: vi.fn(), stopProjectImport: vi.fn() }));
vi.mock("@/api/projects", () => progressMocks);

vi.mock("@/components/files/RemoteFileDialog", () => ({
  __esModule: true,
  default: ({
    open,
    onClose,
    onPick,
  }: {
    open: boolean;
    onClose: () => void;
    onPick: (relativePath: string) => void;
  }) =>
    open ? (
      <div data-testid="mock-remote-file-dialog">
        <button
          type="button"
          data-testid="mock-pick-remote-path"
          onClick={() => onPick("/remote/project-path")}
        >
          Pick remote path
        </button>
        <button
          type="button"
          data-testid="mock-close-remote-browser"
          onClick={onClose}
        >
          Close remote browser
        </button>
      </div>
    ) : null,
}));

describe("ImportProjectDialog", () => {
  const onClose = vi.fn();
  const onImport = vi.fn();
  const resolveBrowserPaths = vi.fn();
  const listRemoteDirectory = vi.fn();
  const previewRemoteEntry = vi.fn();
  const buildDownloadUrl = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    progressMocks.fetchProjectImportProgress.mockResolvedValue(null);
  });

  it("renders the dialog title when open", () => {
    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );

    expect(screen.getByText("Import project")).toBeInTheDocument();
    expect(screen.getByText("Project location")).toBeInTheDocument();
    expect(screen.getByText("Project name (Optional)")).toBeInTheDocument();
  });

  it("keeps the import button disabled until a project location is provided", () => {
    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );

    const importButton = screen.getByRole("button", { name: "Import" });
    expect(importButton).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText("/path/to/project"), {
      target: { value: "/tmp/project" },
    });

    expect(importButton).toBeEnabled();
  });

  it("calls onImport with trimmed values and closes on success", async () => {
    onImport.mockResolvedValue(undefined);

    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("/path/to/project"), {
      target: { value: "  /tmp/project  " },
    });

    fireEvent.change(screen.getByPlaceholderText("Imported project name"), {
      target: { value: "  Imported Alpha  " },
    });

    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => {
      expect(onImport).toHaveBeenCalledWith({
        importId: expect.any(String),
        projectLocation: "/tmp/project",
        projectName: "Imported Alpha",
      });
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("passes undefined projectName when the optional name is blank", async () => {
    onImport.mockResolvedValue(undefined);

    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("/path/to/project"), {
      target: { value: "/tmp/project" },
    });

    fireEvent.change(screen.getByPlaceholderText("Imported project name"), {
      target: { value: "   " },
    });

    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => {
      expect(onImport).toHaveBeenCalledWith({
        importId: expect.any(String),
        projectLocation: "/tmp/project",
        projectName: undefined,
      });
    });
  });

  it("shows an error toast when import fails", async () => {
    onImport.mockRejectedValue(new Error("Import failed badly"));

    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("/path/to/project"), {
      target: { value: "/tmp/project" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Import" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Import failed badly");
    });

    expect(onClose).not.toHaveBeenCalled();
  });

  it("opens the remote browser and uses the picked path", async () => {
    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Browse project location" }),
    );

    expect(
      await screen.findByTestId("mock-remote-file-dialog"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mock-pick-remote-path"));

    expect(
      screen.getByDisplayValue("/remote/project-path"),
    ).toBeInTheDocument();

    expect(
      screen.queryByTestId("mock-remote-file-dialog"),
    ).not.toBeInTheDocument();
  });

  it("shows how far the import has gone while it runs", async () => {
    let finish: () => void = () => undefined;
    onImport.mockImplementation(() => new Promise<void>((resolve) => { finish = resolve; }));
    progressMocks.fetchProjectImportProgress.mockResolvedValue({
      step: "copying", done: 512 * 1024 ** 2, total: 2 * 1024 ** 3, unit: "bytes", stepStartedAt: 100,
      updatedAt: 110 });
    render(
      <ImportProjectDialog
        open={true}
        onClose={onClose}
        onImport={onImport}
        resolveBrowserPaths={resolveBrowserPaths}
        listRemoteDirectory={listRemoteDirectory}
        previewRemoteEntry={previewRemoteEntry}
        buildDownloadUrl={buildDownloadUrl}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText("/path/to/project"), { target: { value: "/tmp/project" } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    const shown = await screen.findByTestId("import-progress");
    await waitFor(() => expect(shown).toHaveTextContent("Copying its files into ScipionWeb"));
    expect(shown).toHaveTextContent("Step 1 of 3 · 512.0 MB of 2.0 GB (25 %) · less than a minute left");
    const importId = onImport.mock.calls[0][0].importId;
    expect(progressMocks.fetchProjectImportProgress).toHaveBeenCalledWith(importId);
    finish();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});

describe("ImportProjectDialog stop", () => {
  it("stops the import after asking, and says what it does", async () => {
    let fail: (error: Error) => void = () => undefined;
    const onImport = vi.fn((_payload: { importId?: string }) => new Promise<void>((_, reject) => { fail = reject; }));
    const onClose = vi.fn();
    progressMocks.fetchProjectImportProgress.mockResolvedValue({ step: "copying", done: 1, total: 10, unit: "bytes" });
    progressMocks.stopProjectImport.mockImplementation(async () => {
      fail(new Error("The import was stopped: what it had copied is being removed"));
    });
    render(<ImportProjectDialog open={true} onClose={onClose} onImport={onImport} resolveBrowserPaths={vi.fn()}
                                listRemoteDirectory={vi.fn()} previewRemoteEntry={vi.fn()} buildDownloadUrl={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText("/path/to/project"), { target: { value: "/tmp/project" } });
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop the import" }));
    expect(screen.getByText(/What it has copied is removed; the original project stays as it is/)).toBeTruthy();
    // Going on keeps it
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    expect(progressMocks.stopProjectImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop the import" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, stop it" }));
    await waitFor(() => expect(progressMocks.stopProjectImport).toHaveBeenCalledWith(onImport.mock.calls[0]?.[0]?.importId));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("The import was stopped: what it had copied is being removed.");
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("describeImportProgress", () => {
  it("says the step, how much is done and the time left", () => {
    expect(describeImportProgress(null)).toEqual({ text: "Starting…", detail: "", percent: null });
    expect(describeImportProgress({ step: "counting", done: 0, total: 0 }).percent).toBeNull();
    const reading = describeImportProgress({ step: "reading", done: 30, total: 120, unit: "protocols",
                                             stepStartedAt: 0, updatedAt: 600 });
    expect(reading.text).toBe("Reading its protocols");
    expect(reading.detail).toBe("Step 2 of 3 · 30 of 120 (25 %) · about 30 min left");
    expect(reading.percent).toBe(25);
  });
});
