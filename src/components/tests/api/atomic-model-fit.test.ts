import { describe, expect, it, vi } from "vitest";

import { fetchWithAuth } from "@/api/auth";
import { PROJECT_REFRESH_REQUESTED_EVENT } from "@/utils/project-events";

vi.mock("@/api/auth", () => ({
  fetchWithAuth: vi.fn(),
}));

describe("saving an atomic model moved by hand", () => {
  it("sends the moves and asks the project page to show the new run", async () => {
    vi.mocked(fetchWithAuth).mockResolvedValue(
      new Response(JSON.stringify({ protocolId: "31", label: "my fit" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const refreshed: number[] = [];
    const listener = (event: Event) => refreshed.push((event as CustomEvent).detail.projectId);
    window.addEventListener(PROJECT_REFRESH_REQUESTED_EVENT, listener);

    const { default: service } = await import("@/adapters/projectsAdapter");
    const saved = await service.saveAtomicModelFit!(
      7, 218, "outputVolume", 0, { protocolId: "219", outputName: "outputPdb", itemId: null },
      { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], steps: [] }, "my fit",
    );
    window.removeEventListener(PROJECT_REFRESH_REQUESTED_EVENT, listener);

    expect(saved).toEqual({ protocolId: "31", label: "my fit" });
    expect(String(vi.mocked(fetchWithAuth).mock.calls[0][0])).toContain(
      "/projects/7/protocols/218/outputs/outputVolume/volumes/0/atomic-model/fit",
    );
    expect(JSON.parse(String((vi.mocked(fetchWithAuth).mock.calls[0][1] as RequestInit).body))).toMatchObject({
      modelProtocolId: "219", modelOutputName: "outputPdb", name: "my fit", steps: [],
    });
    expect(refreshed).toEqual([7]);
  });
});
