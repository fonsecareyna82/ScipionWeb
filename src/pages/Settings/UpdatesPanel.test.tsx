import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getUpdates: vi.fn(),
    checkForUpdates: vi.fn(),
    getUpdateStatus: vi.fn(),
    startUpdate: vi.fn(),
}));
vi.mock("@/api/systemUpdates", () => api);
vi.mock("react-hot-toast", () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import UpdatesPanel from "./UpdatesPanel";

const OVERVIEW = {
    installed: { version: "v4.0.0", lastUpdateAt: "20261204T154629Z", lastUpdateVersion: "v4.0.0", buildKnown: true },
    published: null,
    canRun: true,
    whyNot: "",
    status: null,
    backups: [{ name: "20261204T154629Z", when: "2026-12-04 15:46 UTC", madeBy: "update", contents: "API + Web" }],
};

const RUNNING = {
    title: "ScipionWeb update", state: "running", startedAt: "2026-12-05T10:00:00+01:00", updatedAt: "",
    elapsed: 20, logPath: "/x/update.log", outcome: "", error: "", tail: [], results: [],
    steps: [{ number: 1, title: "Finding the release", failed: false, seconds: 0.4 }],
    current: { number: 2, title: "Downloading API archive", elapsed: 3, lastLine: "api.zip: 40%" },
};

describe("UpdatesPanel", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        api.getUpdates.mockResolvedValue(OVERVIEW);
        api.startUpdate.mockResolvedValue({ pid: 1, output: "/x" });
    });

    it("checks for a newer build when asked", async () => {
        api.checkForUpdates.mockResolvedValue({
            version: "v4.0.0", publishedAt: "2026-12-05T09:00:00Z", state: "newer", checkedAt: "2026-12-05T10:00:00Z",
            summary: "A newer build of ScipionWeb v4.0.0 is available.",
        });
        render(<UpdatesPanel />);
        fireEvent.click(await screen.findByRole("button", { name: "Check now" }));
        expect(await screen.findByText("A newer build is available")).toBeInTheDocument();
        expect(screen.getByText(/A newer build of ScipionWeb v4.0.0 is available/)).toBeInTheDocument();
    });

    it("does not offer to update when the newest build is installed", async () => {
        api.checkForUpdates.mockResolvedValue({
            version: "v4.0.0", publishedAt: "2026-12-05T09:00:00Z", state: "current", checkedAt: "2026-12-05T10:00:00Z",
            summary: "ScipionWeb is up to date.",
        });
        render(<UpdatesPanel />);
        expect(await screen.findByRole("button", { name: "Update now" })).toBeEnabled();
        fireEvent.click(screen.getByRole("button", { name: "Check now" }));
        expect(await screen.findByText("Up to date")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Update now" })).toBeDisabled();
    });

    it("follows an update through the restart and offers to reload", async () => {
        const done = { ...RUNNING, state: "done", outcome: "Update completed", current: null,
                       results: [["Web", "http://server:8080/"]] };
        api.getUpdateStatus
            .mockResolvedValueOnce({ status: RUNNING })
            .mockRejectedValueOnce(new Error("Failed to fetch"))
            .mockResolvedValue({ status: done });
        render(<UpdatesPanel />);
        fireEvent.click(await screen.findByRole("button", { name: "Update now" }));
        const dialog = screen.getByRole("dialog");
        fireEvent.click(within(dialog).getByRole("button", { name: "Update" }));
        await waitFor(() => expect(api.startUpdate).toHaveBeenCalledWith({ action: "update" }));

        expect(await screen.findByText("Downloading API archive", {}, { timeout: 4000 })).toBeInTheDocument();
        expect(screen.getByText("api.zip: 40%")).toBeInTheDocument();
        expect(await screen.findByText(/The server is restarting/, {}, { timeout: 4000 })).toBeInTheDocument();
        expect(await screen.findByText("Update completed", {}, { timeout: 6000 })).toBeInTheDocument();
        expect(screen.getByText("http://server:8080/")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    }, 15000);

    it("goes back to a backup after asking", async () => {
        api.getUpdateStatus.mockResolvedValue({ status: { ...RUNNING, state: "done", current: null } });
        render(<UpdatesPanel />);
        fireEvent.click(await screen.findByRole("button", { name: "Go back to this" }));
        fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Go back" }));
        await waitFor(() => expect(api.startUpdate).toHaveBeenCalledWith(
            { action: "rollback", backup: "20261204T154629Z" }));
    });

    it("says why it cannot update from here", async () => {
        api.getUpdates.mockResolvedValue({ ...OVERVIEW, canRun: false, whyNot: "This API was not started with 'scipionapi start'." });
        render(<UpdatesPanel />);
        expect(await screen.findByText(/was not started with 'scipionapi start'/)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Update now" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Go back to this" })).toBeDisabled();
    });
});
