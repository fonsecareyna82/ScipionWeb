import { describe, expect, it, vi } from "vitest";

import { fetchWithAuth } from "@/api/auth";

vi.mock("@/api/auth", () => ({
  fetchWithAuth: vi.fn(),
}));

describe("listing the external viewers of an output", () => {
  it("keeps which viewers are shown as a form of the web", async () => {
    vi.mocked(fetchWithAuth).mockResolvedValue(
      new Response(JSON.stringify({ viewers: [
        { id: "atomstruct", label: "AtomStruct", available: true, formViewerId: "pwchem.viewers:AtomStructViewer" },
        { id: "chimera", label: "Chimera", available: true },
      ] }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );

    const { listExternalViewers } = await import("@/api/projects");
    const viewers = await listExternalViewers(7, 219, "outputPdb", { objectKind: "atomstruct" });

    expect(viewers.map((viewer) => viewer.formViewerId)).toEqual(["pwchem.viewers:AtomStructViewer", null]);
  });
});
