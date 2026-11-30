import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-hot-toast", () => ({ default: toastMocks }));
vi.mock("@/ProjectServiceContext", () => ({ useProjectService: () => ({
  resolveBrowserPaths: vi.fn(), listRemoteDirectory: vi.fn(), previewRemoteEntry: vi.fn(),
  buildProtocolDownloadUrl: vi.fn() }) }));
// Our file dialog, in its save mode: picks a folder and a name
vi.mock("@/components/files/RemoteFileDialog", () => ({
  default: ({ mode, defaultFilename, onPick, confirmLabel }: any) => (
    <div role="dialog">
      <span>{mode}</span>
      <button type="button" onClick={() => onPick("/data/out", { name: "out", isDir: true }, defaultFilename)}>
        {confirmLabel}
      </button>
    </div>
  ),
}));

import SaveToServerDialog from "@/components/files/SaveToServerDialog";

describe("SaveToServerDialog", () => {
  it("saves in the folder chosen in our file dialog, and says where", async () => {
    const save = vi.fn().mockResolvedValue({ path: "/data/out/p_report.pdf" });
    const onClose = vi.fn();
    render(<SaveToServerDialog title="Save the report" defaultFilename="p_report.pdf" save={save} onClose={onClose} />);
    expect(screen.getByRole("dialog")).toHaveTextContent("save");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledWith("/data/out", "p_report.pdf");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(toastMocks.success).toHaveBeenCalledWith("Saved as /data/out/p_report.pdf");
  });

  it("stays open and says why when it cannot be saved", async () => {
    const save = vi.fn().mockRejectedValue(new Error("You may not write in /data/out"));
    const onClose = vi.fn();
    render(<SaveToServerDialog title="Save" defaultFilename="w.json" save={save} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith("You may not write in /data/out"));
    expect(onClose).not.toHaveBeenCalled();
  });
});
