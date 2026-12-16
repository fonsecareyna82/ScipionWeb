import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serviceMocks = vi.hoisted(() => ({
    fetchOutputAtomicModels: vi.fn(),
    fetchAtomicModelAlone: vi.fn(),
}));

vi.mock("@/ProjectServiceContext", () => ({
    useProjectService: () => serviceMocks,
}));

vi.mock("../../analyze/atomic-model-view", () => ({
    default: ({ model, style, resetViewKey }: any) => (
        <div
            data-testid="mock-atomic-view"
            data-file={model.fileName}
            data-style={`${style.representation}/${style.colorBy}`}
            data-reset={resetViewKey}
        />
    ),
}));

vi.mock("../../analyze/ExternalViewersBar", () => ({
    default: ({ protocolId, outputName, objectId, objectKind }: any) => (
        <div data-testid="mock-external-viewers" data-target={`${protocolId}|${outputName}|${objectId ?? ""}|${objectKind}`} />
    ),
}));

vi.mock("../../analyze/volume-viewer", () => ({
    default: ({ protocolId, outputName, initialAtomicModel }: any) => (
        <div
            data-testid="mock-volume-viewer"
            data-map={`${protocolId}|${outputName}`}
            data-model={JSON.stringify(initialAtomicModel)}
        />
    ),
}));

import AtomicModelViewer from "../../analyze/atomic-model-viewer";

function modelAlone(fileName: string, itemId: string | null, map: any = null) {
    return {
        atomCount: 4579, modelCount: 1, chains: ["A", "B", "C", "D"], positions: [0, 0, 0], elements: ["C"],
        chainIndex: [0], residueNumbers: [1], residueNames: ["ALA"], atomNames: ["CA"], hetero: [0], bonds: [],
        bFactors: [12.5, 80, 40],
        bondsOmitted: false, backbone: [], samplingRate: 1, center: [0, 0, 0], radius: 30, itemId, fileName, map,
    };
}

describe("AtomicModelViewer", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("shows a single model on its own and then over its map", async () => {
        serviceMocks.fetchOutputAtomicModels.mockResolvedValue([{ itemId: null, fileName: "5ni1.cif", hasMap: true }]);
        serviceMocks.fetchAtomicModelAlone.mockResolvedValue(
            modelAlone("5ni1.cif", null, { protocolId: "218", outputName: "outputVolume" }),
        );
        render(<AtomicModelViewer projectId={7} protocolId={219} outputName="outputPdb" />);

        expect(await screen.findByTestId("mock-atomic-view")).toHaveAttribute("data-file", "5ni1.cif");
        expect(serviceMocks.fetchAtomicModelAlone).toHaveBeenCalledWith(7, 219, "outputPdb", null);
        expect(screen.getByText("5ni1.cif: 4,579 atoms in 4 chains.")).toBeInTheDocument();
        // Chimera and the other desktop viewers can open the model shown
        expect(screen.getByTestId("mock-external-viewers")).toHaveAttribute("data-target", "219|outputPdb||atomstruct");
        // A single model needs no list
        expect(screen.queryByText("Models")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "sticks" }));
        fireEvent.click(screen.getByRole("button", { name: "element" }));
        expect(screen.getByTestId("mock-atomic-view")).toHaveAttribute("data-style", "sticks/element");
        fireEvent.click(screen.getByRole("button", { name: "b-factor" }));
        expect(screen.getByTestId("mock-atomic-view")).toHaveAttribute("data-style", "sticks/bfactor");
        expect(screen.getByText("≤ 13.6 Å²")).toBeInTheDocument();
        expect(screen.getByText("≥ 78.4 Å²")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
        expect(screen.getByTestId("mock-atomic-view")).toHaveAttribute("data-reset", "1");

        fireEvent.click(screen.getByRole("button", { name: "Show with its map" }));
        const viewer = screen.getByTestId("mock-volume-viewer");
        expect(viewer).toHaveAttribute("data-map", "218|outputVolume");
        expect(JSON.parse(viewer.getAttribute("data-model")!)).toEqual({
            protocolId: "219", outputName: "outputPdb", itemId: null,
        });

        fireEvent.click(screen.getByRole("button", { name: "The model alone" }));
        expect(screen.getByTestId("mock-atomic-view")).toBeInTheDocument();
    });

    it("lists the models of a set and shows the one chosen", async () => {
        serviceMocks.fetchOutputAtomicModels.mockResolvedValue([
            { itemId: "1", fileName: "first.pdb", hasMap: false },
            { itemId: "2", fileName: "second.cif", hasMap: false },
        ]);
        serviceMocks.fetchAtomicModelAlone.mockImplementation((_p: any, _q: any, _o: any, itemId: string) =>
            Promise.resolve(modelAlone(itemId === "2" ? "second.cif" : "first.pdb", itemId)),
        );
        render(<AtomicModelViewer projectId={7} protocolId={220} outputName="outputAtomStructs" />);

        expect(await screen.findByTestId("mock-atomic-view")).toHaveAttribute("data-file", "first.pdb");
        expect(screen.getByText("2 item(s)")).toBeInTheDocument();
        // Without a map, there is no way to show it
        expect(screen.queryByRole("button", { name: "Show with its map" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByText("second.cif"));
        await waitFor(() => expect(screen.getByTestId("mock-atomic-view")).toHaveAttribute("data-file", "second.cif"));
        expect(serviceMocks.fetchAtomicModelAlone).toHaveBeenLastCalledWith(7, 220, "outputAtomStructs", "2");
        expect(screen.getByTestId("mock-external-viewers")).toHaveAttribute("data-target", "220|outputAtomStructs|2|atomstruct");
    });

    it("says when the model cannot be read", async () => {
        serviceMocks.fetchOutputAtomicModels.mockResolvedValue([{ itemId: null, fileName: "gone.pdb", hasMap: false }]);
        serviceMocks.fetchAtomicModelAlone.mockRejectedValue(new Error("The file of the atomic model was not found"));
        render(<AtomicModelViewer projectId={7} protocolId={219} outputName="outputPdb" />);

        expect(await screen.findByText("The file of the atomic model was not found")).toBeInTheDocument();
    });
});
