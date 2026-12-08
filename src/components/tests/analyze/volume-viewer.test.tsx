import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const serviceMocks = vi.hoisted(() => ({
    listOutputVolumes: vi.fn(),
    getVolumeInfo: vi.fn(),
    getVolumeHistogram: vi.fn(),
    fetchVolumeSliceObjectUrl: vi.fn(),
    fetchVolumeSlicesBatch: vi.fn(),
    getVolumeSurfaceMesh: vi.fn(),
    getVolumeData3d: vi.fn(),
    fetchProjectVolumeOutputs: vi.fn(),
    fetchProjectProjectionAlignedSets: vi.fn(),
    fetchAngularDistribution: vi.fn(),
    fetchProjectAtomicModels: vi.fn(),
    fetchAtomicModelForVolume: vi.fn(),
    saveAtomicModelFit: vi.fn(),
    fitAtomicModelToMap: vi.fn(),
}));

beforeAll(() => {
    if (!window.PointerEvent) {
        Object.defineProperty(window, "PointerEvent", {
            writable: true,
            configurable: true,
            value: MouseEvent,
        });
    }
});

function renderViewerWithInvalidMetadataIds() {
    return render(
        <VolumeViewer
            projectId={"abc"}
            protocolId={"def"}
            outputName="volumeOutput"
            pointerClass="SetOfVolumes"
        />,
    );
}


vi.mock("@/ProjectServiceContext", () => ({
    useProjectService: () => serviceMocks,
}));

vi.mock("react-plotly.js", () => ({
    default: ({ data, layout }: { data?: Array<{ type?: string; x?: number[]; width?: number[] }>; layout?: any }) => (
        <div
            data-testid="mock-plotly"
            data-x-values={JSON.stringify(data?.[0]?.x ?? [])}
            data-width-values={JSON.stringify(data?.[0]?.width ?? [])}
            data-x-range={JSON.stringify(layout?.xaxis?.range ?? null)}
        >
            {data?.[0]?.type ?? "plot"}
        </div>
    ),
}));

vi.mock("../../analyze/gpu-volume-view", () => ({
    default: ({ resetViewKey = 0, cameraCommand, clipBounds, sliceVisibility }: any) => (
        <div
            data-testid="mock-gpu-volume"
            data-reset-view-key={resetViewKey}
            data-camera-preset={cameraCommand?.preset ?? ""}
            data-camera-key={cameraCommand?.key ?? 0}
            data-clip-x={JSON.stringify(clipBounds?.x ?? [])}
            data-slice-x-visible={String(Boolean(sliceVisibility?.x))}
        >
            Mock GpuVolumeView
        </div>
    ),
}));

const meshCapture = vi.fn(async (_options: { scale: number; transparent: boolean }) => new Blob(["png"], { type: "image/png" }));

vi.mock("../../analyze/mesh-volume-view", () => ({
    default: ({ resetViewKey = 0, cameraCommand, clipBounds, sliceVisibility, renderStyle, colorMode, previewMesh, innerMesh, opacity, captureRef, angularDistribution, angularSpikeLength, atomicModel, atomicStyle, atomicMoveSteps, atomicMovePart, atomicMoveEnabled, onAtomicMoveChange }: any) => {
        if (captureRef) captureRef.current = meshCapture;
        return (
        <div
            data-testid="mock-mesh-volume"
            data-preview-triangles={previewMesh ? previewMesh.indices.length / 3 : 0}
            data-inner-triangles={innerMesh ? innerMesh.indices.length / 3 : 0}
            data-opacity={opacity}
            data-render-style={JSON.stringify(renderStyle ?? {})}
            data-color-mode={colorMode ?? ""}
            data-angular-directions={angularDistribution ? angularDistribution.directions.length : 0}
            data-angular-spike-length={angularSpikeLength ?? ""}
            data-atomic-atoms={atomicModel ? atomicModel.atomCount : 0}
            data-atomic-style={atomicStyle ? `${atomicStyle.representation}/${atomicStyle.colorBy}` : ""}
            data-atomic-steps={JSON.stringify((atomicMoveSteps ?? []).map((step: any) => step.part.kind))}
            data-atomic-part={JSON.stringify(atomicMovePart ?? null)}
            data-atomic-move-enabled={String(Boolean(atomicMoveEnabled))}
            data-reset-view-key={resetViewKey}
            data-camera-preset={cameraCommand?.preset ?? ""}
            data-camera-key={cameraCommand?.key ?? 0}
            data-clip-x={JSON.stringify(clipBounds?.x ?? [])}
            data-slice-x-visible={String(Boolean(sliceVisibility?.x))}
        >
            Mock MeshVolumeView
            <button
                type="button"
                onClick={() => onAtomicMoveChange?.({
                    part: atomicMovePart ?? { kind: "model" },
                    move: { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [2, 0, 0] },
                })}
            >
                mock drag model
            </button>
        </div>
        );
    },
}));

vi.mock("../../analyze/metadata-viewer", () => ({
    MetadataViewer: ({ outputName, outputClassName }: { outputName: string; outputClassName?: string }) => (
        <div>Mock MetadataViewer {outputName}{outputClassName ? ` (${outputClassName})` : ""}</div>
    ),
}));

vi.mock("lucide-react", async () => {
    const actual = await vi.importActual<Record<string, unknown>>("lucide-react");

    return {
        ...actual,
        HelpCircle: (props: Record<string, unknown>) => (
            <svg data-testid="help-icon" {...props} />
        ),
        Play: (props: Record<string, unknown>) => (
            <svg data-testid="play-icon" {...props} />
        ),
        Pause: (props: Record<string, unknown>) => (
            <svg data-testid="pause-icon" {...props} />
        ),
    };
});

function getButtonFromTestId(testId: string): HTMLButtonElement {
    const icon = screen.getByTestId(testId);
    const button = icon.closest("button");

    if (!button) {
        throw new Error(`Button for ${testId} was not found`);
    }

    return button as HTMLButtonElement;
}

function getNthButtonFromTestId(testId: string, index: number): HTMLButtonElement {
    const icon = screen.getAllByTestId(testId)[index];
    const button = icon.closest("button");

    if (!button) {
        throw new Error(`Button ${index} for ${testId} was not found`);
    }

    return button as HTMLButtonElement;
}

import VolumeViewer from "../../analyze/volume-viewer";

type Deferred<T> = {
    promise: Promise<T>;
    resolve: (value: T) => void;
    reject: (reason?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;

    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return { promise, resolve, reject };
}

function makeVolumes() {
    return [
        { id: 1, scipionItemId: 31, label: "Vol A" },
        { id: 2, scipionItemId: 32, label: "Vol B" },
    ];
}

function makeInfo(id: number) {
    if (id === 2) {
        return {
            dims: [8, 10, 12],
            min: -2.5,
            max: 3.2,
            mean: 0.4,
            std: 1.1,
        };
    }

    return {
        dims: [5, 6, 7],
        min: -1.2,
        max: 2.8,
        mean: 0.7,
        std: 0.9,
    };
}

function makeHistogram() {
    return {
        binEdges: [0, 1, 2, 3],
        counts: [4, 2, 1],
    };
}

function makeSliceUrl(axis: string, index: number) {
    return {
        url: `blob:${axis}-${index}`,
        revoke: vi.fn(),
    };
}

function makeSurfaceMesh() {
    return {
        vertices: [
            0, 0, 0,
            1, 0, 0,
            0, 1, 0,
        ],
        indices: [0, 1, 2],
        vertexCount: 3,
        triangleCount: 1,
        level: 0.75,
        rangeMin: -1.2,
        rangeMax: 2.8,
    };
}

function make3dData() {
    return {
        dims: [7, 6, 5],
        values: Array.from({ length: 7 * 6 * 5 }, (_, i) => i / 10),
        order: "xyz",
        min: 0,
        max: 20.9,
    };
}

function renderViewer() {
    return render(
        <VolumeViewer
            projectId={1}
            protocolId={2}
            outputName="volumeOutput"
            pointerClass="SetOfVolumes"
        />,
    );
}

describe("VolumeViewer", () => {
    beforeEach(() => {
        vi.clearAllMocks();

        class ResizeObserverMock {
            observe() { }
            disconnect() { }
            unobserve() { }
        }

        vi.stubGlobal("ResizeObserver", ResizeObserverMock);

        serviceMocks.listOutputVolumes.mockResolvedValue(makeVolumes());
        serviceMocks.fetchProjectProjectionAlignedSets.mockResolvedValue([]);
        serviceMocks.fetchProjectAtomicModels.mockResolvedValue([]);

        serviceMocks.getVolumeInfo.mockImplementation(
            async (
                _projectId: number,
                _protocolId: number,
                _outputName: string,
                volumeId: number,
            ) => makeInfo(Number(volumeId)),
        );

        serviceMocks.getVolumeHistogram.mockResolvedValue(makeHistogram());

        serviceMocks.fetchVolumeSliceObjectUrl.mockImplementation(
            async (
                _projectId: number,
                _protocolId: number,
                _outputName: string,
                _volumeId: number,
                sliceIndex: number,
                options?: { axis?: string },
            ) => makeSliceUrl(String(options?.axis ?? "z"), Number(sliceIndex)),
        );

        serviceMocks.getVolumeSurfaceMesh.mockResolvedValue(makeSurfaceMesh());
        serviceMocks.getVolumeData3d.mockResolvedValue(make3dData());
        serviceMocks.fetchVolumeSlicesBatch.mockResolvedValue({
            volumeId: "1",
            fmt: "webp",
            items: [],
            errors: [],
        });
    });

    it("shows a loading state while the volume list is pending", async () => {
        const deferred = createDeferred<ReturnType<typeof makeVolumes>>();
        serviceMocks.listOutputVolumes.mockReturnValueOnce(deferred.promise);

        renderViewer();

        expect(screen.getAllByRole("progressbar").length).toBeGreaterThan(0);

        deferred.resolve([]);

        await waitFor(() => {
            expect(
                screen.getByText("No volumes in this output."),
            ).toBeInTheDocument();
        });
    });

    it("shows an error when loading the volume list fails", async () => {
        serviceMocks.listOutputVolumes.mockRejectedValueOnce(
            new Error("Volume list failed"),
        );

        renderViewer();

        await waitFor(() => {
            expect(screen.getByText("Volume list failed")).toBeInTheDocument();
        });
    });

    it("shows the empty state when no volumes are returned", async () => {
        serviceMocks.listOutputVolumes.mockResolvedValueOnce([]);

        renderViewer();

        await waitFor(() => {
            expect(
                screen.getByText("No volumes in this output."),
            ).toBeInTheDocument();
        });
    });

    it("auto-selects the first volume and loads its metadata", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        await waitFor(() => {
            expect(serviceMocks.getVolumeInfo).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
            );
        });

        await waitFor(() => {
            expect(screen.getByText("-1.200")).toBeInTheDocument();
            expect(screen.getByText("2.800")).toBeInTheDocument();
            expect(screen.getByText("0.700")).toBeInTheDocument();
            expect(screen.getByText("0.900")).toBeInTheDocument();
        });
    });

    it("reports the automatically selected volume to an integrated parent", async () => {
        const onSelectedVolumeChange = vi.fn();

        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfTomograms"
                onSelectedVolumeChange={onSelectedVolumeChange}
            />,
        );

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        await waitFor(() => {
            expect(onSelectedVolumeChange).toHaveBeenCalledWith({
                id: 1,
                scipionItemId: 31,
                label: "Vol A",
                name: undefined,
                tomoId: null,
                tsId: null,
            });
        });
    });

    it("filters tomograms by persistent review status", async () => {
        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfTomograms"
                reviewedScipionItemIds={[31]}
                reviewFilter="pending"
            />,
        );

        expect(await screen.findByText("Vol B")).toBeInTheDocument();
        expect(screen.queryByText("Vol A")).not.toBeInTheDocument();

        await waitFor(() => {
            expect(serviceMocks.getVolumeInfo).toHaveBeenLastCalledWith(
                1,
                2,
                "volumeOutput",
                2,
            );
        });
    });

    it("filters tomograms by matching advanced review criteria", async () => {
        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfTomograms"
                matchingReviewScipionItemIds={[32]}
            />,
        );

        expect(await screen.findByText("Vol B")).toBeInTheDocument();
        expect(screen.queryByText("Vol A")).not.toBeInTheDocument();
    });

    it("marks reviewed tomograms in the unfiltered list", async () => {
        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfTomograms"
                reviewedScipionItemIds={[31]}
                reviewFilter="all"
            />,
        );

        expect(await screen.findByLabelText("Vol A reviewed")).toBeInTheDocument();
        expect(screen.getByLabelText("Vol B pending")).toBeInTheDocument();
    });

    it("selects the next unreviewed tomogram on request", async () => {
        const onSelectedVolumeChange = vi.fn();
        const { rerender } = render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfTomograms"
                reviewedScipionItemIds={[31]}
                nextUnreviewedRequest={0}
                onSelectedVolumeChange={onSelectedVolumeChange}
            />,
        );

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        rerender(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfTomograms"
                reviewedScipionItemIds={[31]}
                nextUnreviewedRequest={1}
                onSelectedVolumeChange={onSelectedVolumeChange}
            />,
        );

        await waitFor(() => {
            expect(onSelectedVolumeChange).toHaveBeenLastCalledWith(
                expect.objectContaining({ id: 2, scipionItemId: 32 }),
            );
            expect(serviceMocks.getVolumeInfo).toHaveBeenLastCalledWith(
                1,
                2,
                "volumeOutput",
                2,
            );
        });
    });

    it("keeps the current slice on screen while another volume loads, without a loading page", async () => {
        renderViewer();
        await waitFor(() => expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled());
        await waitFor(() => expect(screen.queryByText(/Loading (tomogram|slices)/)).not.toBeInTheDocument());

        const info = createDeferred<ReturnType<typeof makeInfo>>();
        const slice = createDeferred<ReturnType<typeof makeSliceUrl>>();
        serviceMocks.getVolumeInfo.mockImplementation(async (_p: number, _r: number, _o: string, volumeId: number) =>
            Number(volumeId) === 2 ? info.promise : makeInfo(Number(volumeId)));
        serviceMocks.fetchVolumeSliceObjectUrl.mockImplementation(async (
            _p: number, _r: number, _o: string, volumeId: number, sliceIndex: number, options?: { axis?: string },
        ) => (Number(volumeId) === 2 ? slice.promise : makeSliceUrl(String(options?.axis ?? "z"), Number(sliceIndex))));

        fireEvent.click(screen.getByText("Vol B"));

        // The previous slice stays, with a small note, while the new volume is read and its slice comes
        expect(await screen.findByRole("status", { name: "Loading the selected volume" })).toBeInTheDocument();
        info.resolve(makeInfo(2));
        await waitFor(() => expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalledWith(
            1, 2, "volumeOutput", 2, expect.any(Number), expect.anything()));
        expect(screen.queryByText(/Loading (tomogram|slices)/)).not.toBeInTheDocument();
        expect(screen.getByRole("status", { name: "Loading the selected volume" })).toBeInTheDocument();

        slice.resolve(makeSliceUrl("z", 3));
        await waitFor(() => expect(screen.queryByRole("status", { name: "Loading the selected volume" })).not.toBeInTheDocument());
        expect(screen.queryByText(/Loading (tomogram|slices)/)).not.toBeInTheDocument();
    });

    it("changes the selected volume and refreshes metadata", async () => {
        renderViewer();

        expect(await screen.findByText("Vol B")).toBeInTheDocument();

        fireEvent.click(screen.getByText("Vol B"));

        await waitFor(() => {
            expect(serviceMocks.getVolumeInfo).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                2,
            );
        });

        expect(screen.getByText("12 × 10 × 8")).toBeInTheDocument();
        expect(screen.getByText("-2.500")).toBeInTheDocument();
        expect(screen.getByText("3.200")).toBeInTheDocument();
        expect(screen.getByText("0.400")).toBeInTheDocument();
        expect(screen.getByText("1.100")).toBeInTheDocument();
    });

    it("switches to 3D map mode and loads the surface mesh", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                expect.objectContaining({
                    maxDim: 256,
                    method: "stride",
                    maxTriangles: 500000,
                }),
            );
        });

        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();
    });

    it("opens true GPU volume rendering from the 3D mode selector", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "volume" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeData3d).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                expect.objectContaining({ maxDim: 256, method: "stride" }),
            );
        });

        expect(await screen.findByText("Mock GpuVolumeView")).toBeInTheDocument();
        expect(screen.queryByText("Hide dust")).not.toBeInTheDocument();
        expect(screen.getByText("Density window")).toBeInTheDocument();
    });

    it("reuses loaded 3D data when switching render modes", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "mesh" }));
        await new Promise((resolve) => window.setTimeout(resolve, 30));
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "volume" }));
        expect(await screen.findByText("Mock GpuVolumeView")).toBeInTheDocument();
        expect(serviceMocks.getVolumeData3d).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "surface" }));
        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "volume" }));
        expect(await screen.findByText("Mock GpuVolumeView")).toBeInTheDocument();
        expect(serviceMocks.getVolumeData3d).toHaveBeenCalledTimes(1);
    });

    it("deduplicates an identical surface request while it is still loading", async () => {
        const deferred = createDeferred<ReturnType<typeof makeSurfaceMesh>>();
        serviceMocks.getVolumeSurfaceMesh.mockReturnValue(deferred.promise);

        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(1);
        });

        fireEvent.click(screen.getByRole("button", { name: "mesh" }));
        await new Promise((resolve) => window.setTimeout(resolve, 30));
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(1);

        deferred.resolve(makeSurfaceMesh());
        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();
    });

    it("expands the 3D canvas and restores its panels with Escape", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Expand 3D view" }));
        expect(screen.queryByText("Volumes")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Map" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Restore 3D panels" })).toBeInTheDocument();

        fireEvent.keyDown(window, { key: "Escape" });
        expect(await screen.findByText("Volumes")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Map" })).toBeInTheDocument();
    });

    it("resets the active 3D renderer without reloading its data", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByText("Mock MeshVolumeView")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Reset 3D view" }));
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-reset-view-key", "1");
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(1);

        fireEvent.click(screen.getByRole("button", { name: "volume" }));
        expect(await screen.findByText("Mock GpuVolumeView")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Reset 3D view" }));
        expect(screen.getByTestId("mock-gpu-volume")).toHaveAttribute("data-reset-view-key", "2");
        expect(serviceMocks.getVolumeData3d).toHaveBeenCalledTimes(1);
    });

    it("requests only the enabled mesh clipping faces and keeps surface data loaded", async () => {
        renderViewer();
        await screen.findByText("Vol A");
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        await screen.findByTestId("mock-mesh-volume");
        serviceMocks.fetchVolumeSliceObjectUrl.mockClear();
        const surfaceCalls = serviceMocks.getVolumeSurfaceMesh.mock.calls.length;
        fireEvent.click(screen.getByRole("button", { name: "Clipping & slices" }));
        fireEvent.click(screen.getByRole("button", { name: "Show X clipping slices" }));
        await waitFor(() => expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalledTimes(2));
        expect(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.map(call => call[5].axis)).toEqual(["x", "x"]);
        // Closed again, the section still says the slices are on
        fireEvent.click(screen.getByRole("button", { name: "Clipping & slices" }));
        expect(screen.getByText("slices shown")).toBeInTheDocument();
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(surfaceCalls);
        expect(serviceMocks.getVolumeData3d).not.toHaveBeenCalled();
    });

    it(
        "updates clipping slices without reloading 3D data",
        async () => {
            renderViewer();

            expect(
                await screen.findByText("Vol A"),
            ).toBeInTheDocument();

            fireEvent.click(
                screen.getByRole(
                    "button",
                    { name: "3D Map" },
                ),
            );

            const meshViewer =
                await screen.findByTestId(
                    "mock-mesh-volume",
                );

            expect(meshViewer).toHaveAttribute(
                "data-clip-x",
                "[0,1]",
            );

            expect(meshViewer).toHaveAttribute(
                "data-slice-x-visible",
                "false",
            );

            const surfaceCalls =
                serviceMocks
                    .getVolumeSurfaceMesh
                    .mock.calls.length;

            fireEvent.click(screen.getByRole("button", { name: "Clipping & slices" }));

            fireEvent.change(
                screen.getByRole(
                    "slider",
                    {
                        name: "X clipping minimum",
                    },
                ),
                {
                    target: {
                        value: "2",
                    },
                },
            );

            fireEvent.click(
                screen.getByRole(
                    "button",
                    {
                        name:
                            "Show X clipping slices",
                    },
                ),
            );

            await waitFor(() => {
                expect(
                    JSON.parse(
                        screen
                            .getByTestId(
                                "mock-mesh-volume",
                            )
                            .getAttribute(
                                "data-clip-x",
                            ) || "[]",
                    )[0],
                ).toBeCloseTo(2 / 6);

                expect(
                    screen.getByTestId(
                        "mock-mesh-volume",
                    ),
                ).toHaveAttribute(
                    "data-slice-x-visible",
                    "true",
                );
            });

            expect(
                serviceMocks
                    .getVolumeSurfaceMesh,
            ).toHaveBeenCalledTimes(
                surfaceCalls,
            );

            fireEvent.click(
                screen.getByRole(
                    "button",
                    { name: "Reset" },
                ),
            );

            expect(
                screen.getByTestId(
                    "mock-mesh-volume",
                ),
            ).toHaveAttribute(
                "data-clip-x",
                "[0,1]",
            );
        },
    );

    it("sends repeatable principal-axis camera commands to the active renderer", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toBeInTheDocument();
        // The camera presets live in the bar over the 3D view
        const chooseCameraPreset = async (label: string) => {
            fireEvent.mouseDown(screen.getByRole("combobox", { name: "3D camera preset" }));
            fireEvent.click(await screen.findByText(label, { selector: "li" }));
        };

        await chooseCameraPreset("Right (+X)");
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-camera-preset", "right");
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-camera-key", "1");

        await chooseCameraPreset("Right (+X)");
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-camera-key", "2");
    });

    it("changes how the surface looks without reloading it", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toBeInTheDocument();
        const surfaceCalls = serviceMocks.getVolumeSurfaceMesh.mock.calls.length;
        fireEvent.click(screen.getByRole("button", { name: "Look" }));
        fireEvent.click(screen.getByRole("button", { name: "Lighting & scene" }));

        const choose = async (comboboxLabel: string, option: string) => {
            fireEvent.mouseDown(screen.getByRole("combobox", { name: comboboxLabel }));
            fireEvent.click(await screen.findByText(option, { selector: "li" }));
        };
        await choose("Surface lighting", "Soft");
        await choose("Surface silhouettes", "Medium");
        await choose("Surface background", "Black");
        fireEvent.click(screen.getByLabelText("Depth cue"));
        fireEvent.click(screen.getByRole("button", { name: "ortho.", hidden: true }));
        fireEvent.change(screen.getByLabelText("Surface color"), { target: { value: "#ff8800" } });
        await choose("Surface coloring", "Radial");

        const view = screen.getByTestId("mock-mesh-volume");
        expect(JSON.parse(view.getAttribute("data-render-style") ?? "{}")).toEqual({
            lighting: "soft",
            outlineWidth: 2,
            background: "black",
            depthCue: true,
            projection: "orthographic",
            surfaceColor: "#ff8800",
            caps: true,
        });
        expect(view).toHaveAttribute("data-color-mode", "radial");
        expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledTimes(surfaceCalls);
    });

    it("opens in 3D with a model already drawn when it comes from the model", async () => {
        serviceMocks.fetchProjectAtomicModels.mockResolvedValue([
            { protocolId: "219", protocolLabel: "import model", outputName: "outputPdb", itemId: null, fileName: "5ni1.cif" },
        ]);
        serviceMocks.fetchAtomicModelForVolume.mockResolvedValue({
            atomCount: 4579, modelCount: 1, chains: ["A"], positions: [1, 2, 3], elements: ["C"], chainIndex: [0],
            residueNumbers: [1], residueNames: ["ALA"], atomNames: ["CA"], hetero: [0], bonds: [], bondsOmitted: false,
            backbone: [], insideFraction: 1, samplingRate: 1, originShifts: [0, 0, 0], originStored: true,
            mapDims: [100, 100, 100],
        });
        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfVolumes"
                initialAtomicModel={{ protocolId: "219", outputName: "outputPdb", itemId: null }}
            />,
        );

        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-atoms", "4579");
        });
        // See-through, so the atoms inside show
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-opacity", "0.5");
        expect(serviceMocks.fetchAtomicModelForVolume).toHaveBeenCalledWith(1, 2, "volumeOutput", 1, {
            protocolId: "219", outputName: "outputPdb", itemId: null,
        });
    });

    it("draws an atomic model of the project over the map", async () => {
        serviceMocks.fetchProjectAtomicModels.mockResolvedValue([
            { protocolId: "7", protocolLabel: "import model", outputName: "outputPdb", itemId: null, fileName: "5ni1.cif" },
        ]);
        serviceMocks.fetchAtomicModelForVolume.mockResolvedValue({
            atomCount: 4579, modelCount: 1, chains: ["A", "B", "C", "D"], positions: [1, 2, 3], elements: ["C"],
            chainIndex: [0], residueNumbers: [1], residueNames: ["ALA"], atomNames: ["CA"], hetero: [0], bonds: [],
            bondsOmitted: false, backbone: [], insideFraction: 0.3, samplingRate: 1, originShifts: [0, 0, 0],
            originStored: false, mapDims: [100, 100, 100],
        });
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-atoms", "0");
        fireEvent.click(screen.getByRole("button", { name: "Overlays" }));
        await waitFor(() => {
            expect(screen.getByRole("combobox", { name: "Atomic model" })).not.toHaveAttribute("aria-disabled", "true");
        });
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Atomic model" }));
        fireEvent.click(await screen.findByText("import model (#7) · 5ni1.cif", { selector: "li" }));

        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-atoms", "4579");
        });
        expect(serviceMocks.fetchAtomicModelForVolume).toHaveBeenCalledWith(1, 2, "volumeOutput", 1, {
            protocolId: "7", outputName: "outputPdb", itemId: null,
        });
        expect(screen.getByText("4,579 atoms in 4 chains.")).toBeInTheDocument();
        // Most atoms outside the box of a map without origin: the user is told why
        expect(screen.getByText(/Only 30% of the atoms fall inside the box of the map: the map has no origin stored/)).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "sticks" }));
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Atomic model color" }));
        fireEvent.click(await screen.findByText("Element", { selector: "li" }));
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-style", "sticks/element");
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Atomic model color" }));
        fireEvent.click(await screen.findByText("B-factor", { selector: "li" }));
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-style", "sticks/bfactor");
    });

    it("moves the atomic model by hand, whole or by parts, and saves it as a new model", async () => {
        serviceMocks.fetchProjectAtomicModels.mockResolvedValue([
            { protocolId: "7", protocolLabel: "import model", outputName: "outputPdb", itemId: null, fileName: "5ni1.cif" },
        ]);
        serviceMocks.fetchAtomicModelForVolume.mockResolvedValue({
            atomCount: 10, modelCount: 1, chains: ["A", "B"],
            positions: [0, 0, 0, 1.33, 0, 0, 5, 5, 5, 6, 6, 6], elements: ["C", "N", "C", "C"],
            chainIndex: [0, 0, 1, 1], residueNumbers: [10, 11, 1, 2], residueNames: ["ALA", "ALA", "ALA", "ALA"],
            atomNames: ["C", "N", "CA", "CA"], hetero: [0, 0, 0, 0], bonds: [], bondsOmitted: false, backbone: [],
            insideFraction: 1, samplingRate: 1, originShifts: [0, 0, 0], originStored: true, mapDims: [100, 100, 100],
        });
        serviceMocks.saveAtomicModelFit.mockResolvedValue({ protocolId: "31", label: "my fit" });
        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfVolumes"
                initialAtomicModel={{ protocolId: "7", outputName: "outputPdb", itemId: null }}
            />,
        );
        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-atoms", "10");
        });
        fireEvent.click(screen.getByRole("button", { name: "Overlays" }));
        const view = () => screen.getByTestId("mock-mesh-volume");
        const steps = () => JSON.parse(view().getAttribute("data-atomic-steps") ?? "[]");
        const part = () => JSON.parse(view().getAttribute("data-atomic-part") ?? "null");
        const choose = async (label: string, option: string) => {
            fireEvent.mouseDown(screen.getByRole("combobox", { name: label }));
            fireEvent.click(await screen.findByText(option, { selector: "li" }));
        };
        expect(view()).toHaveAttribute("data-atomic-move-enabled", "false");
        fireEvent.click(await screen.findByRole("checkbox", { name: "Move the atomic model" }));
        expect(view()).toHaveAttribute("data-atomic-move-enabled", "true");
        expect(screen.getByRole("button", { name: "Save as new model…" })).toBeDisabled();

        // Two drags of the whole model, then the last one taken back
        fireEvent.click(screen.getByRole("button", { name: "mock drag model" }));
        fireEvent.click(screen.getByRole("button", { name: "mock drag model" }));
        expect(steps()).toEqual(["model", "model"]);
        fireEvent.click(screen.getByRole("button", { name: "Undo" }));
        expect(steps()).toEqual(["model"]);

        // Chain B on its own
        await choose("Part of the model to move", "One chain");
        await choose("Chain to move", "Chain B");
        expect(part()).toEqual({ kind: "chain", chain: 1 });
        fireEvent.click(screen.getByRole("button", { name: "mock drag model" }));

        // Residues of chain A: the range starts as the whole chain, and its joins are told
        await choose("Part of the model to move", "Residues of a chain");
        await choose("Chain to move", "Chain A");
        expect(part()).toEqual({ kind: "residues", chain: 0, first: 10, last: 11 });
        fireEvent.change(screen.getByRole("textbox", { name: "First residue" }), { target: { value: "11" } });
        expect(part()).toEqual({ kind: "residues", chain: 0, first: 11, last: 11 });
        expect(screen.getByText("Joins with the rest of the chain: 10–11 1.33 Å (a peptide bond is 1.33 Å).")).toBeInTheDocument();
        fireEvent.change(screen.getByRole("textbox", { name: "First residue" }), { target: { value: "12" } });
        expect(view()).toHaveAttribute("data-atomic-move-enabled", "false");
        expect(screen.getByText("Type the first and last residues (the first not after the last).")).toBeInTheDocument();
        fireEvent.change(screen.getByRole("textbox", { name: "First residue" }), { target: { value: "11" } });
        fireEvent.click(screen.getByRole("button", { name: "mock drag model" }));

        // A hinge turns the side chosen
        await choose("Part of the model to move", "Hinge of a chain");
        fireEvent.change(screen.getByRole("textbox", { name: "Hinge residue" }), { target: { value: "10" } });
        fireEvent.click(screen.getByRole("button", { name: "before it" }));
        expect(part()).toEqual({ kind: "hinge", chain: 0, hinge: 10, side: "before" });
        fireEvent.click(screen.getByRole("button", { name: "mock drag model" }));
        expect(steps()).toEqual(["model", "chain", "residues", "hinge"]);

        fireEvent.click(screen.getByRole("button", { name: "Save as new model…" }));
        fireEvent.change(screen.getByRole("textbox", { name: "Name of the new run" }), { target: { value: "my fit" } });
        fireEvent.click(screen.getByRole("button", { name: "Save" }));
        expect(await screen.findByText(/Saved as run #31 \(my fit\)/)).toBeInTheDocument();
        const turn = { rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [2, 0, 0] };
        expect(serviceMocks.saveAtomicModelFit).toHaveBeenCalledWith(
            1, 2, "volumeOutput", 1, { protocolId: "7", outputName: "outputPdb", itemId: null },
            {
                rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
                translation: [0, 0, 0],
                steps: [
                    { ...turn },
                    { chain: "B", ...turn },
                    { chain: "A", first: 11, last: 11, ...turn },
                    { chain: "A", hinge: 10, side: "before", ...turn },
                ],
            },
            "my fit",
        );

        fireEvent.click(screen.getByRole("button", { name: "Reset" }));
        expect(steps()).toEqual([]);
    });

    it("fits the part chosen into the map from where it was placed, as one more move", async () => {
        serviceMocks.fetchProjectAtomicModels.mockResolvedValue([
            { protocolId: "7", protocolLabel: "import model", outputName: "outputPdb", itemId: null, fileName: "5ni1.cif" },
        ]);
        serviceMocks.fetchAtomicModelForVolume.mockResolvedValue({
            atomCount: 10, modelCount: 1, chains: ["A", "B"], positions: [0, 0, 0, 1, 1, 1], elements: ["C", "C"],
            chainIndex: [0, 1], residueNumbers: [1, 1], residueNames: ["ALA", "ALA"], atomNames: ["CA", "CA"],
            hetero: [0, 0], bonds: [], bondsOmitted: false, backbone: [], insideFraction: 1, samplingRate: 1,
            originShifts: [0, 0, 0], originStored: true, mapDims: [100, 100, 100],
        });
        serviceMocks.fitAtomicModelToMap.mockResolvedValueOnce({
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0.5, 0, 0], before: { density: 0.2, inside: 0.4 },
            after: { density: 0.6, inside: 0.9 }, atoms: 10, turnOnly: false, angle: 0, shift: 0.5, shiftAngstrom: 0.5,
        }).mockResolvedValueOnce({
            rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0], before: { density: 0.6, inside: 0.9 },
            after: { density: 0.6, inside: 0.9 }, atoms: 10, turnOnly: false, angle: 0, shift: 0, shiftAngstrom: 0,
        });
        render(
            <VolumeViewer
                projectId={1}
                protocolId={2}
                outputName="volumeOutput"
                pointerClass="SetOfVolumes"
                initialAtomicModel={{ protocolId: "7", outputName: "outputPdb", itemId: null }}
            />,
        );
        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-atomic-atoms", "10");
        });
        fireEvent.click(screen.getByRole("button", { name: "Overlays" }));
        fireEvent.click(await screen.findByRole("checkbox", { name: "Move the atomic model" }));
        fireEvent.click(screen.getByRole("button", { name: "mock drag model" }));
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Part of the model to move" }));
        fireEvent.click(await screen.findByText("One chain", { selector: "li" }));

        fireEvent.click(screen.getByRole("button", { name: "Fit to map" }));
        expect(await screen.findByText(/Fit to map: turned 0.0° and shifted 0.5 Å; atoms inside the surface 40% → 90%/)).toBeInTheDocument();
        const call = serviceMocks.fitAtomicModelToMap.mock.calls[0];
        expect(call.slice(0, 5)).toEqual([1, 2, "volumeOutput", 1, { protocolId: "7", outputName: "outputPdb", itemId: null }]);
        // The moves made so far, and the part chosen (chain A)
        expect(call[5]).toEqual([{ rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1], translation: [2, 0, 0] }]);
        expect(call[6]).toEqual({ chain: "A" });
        const steps = () => JSON.parse(screen.getByTestId("mock-mesh-volume").getAttribute("data-atomic-steps") ?? "[]");
        expect(steps()).toEqual(["model", "chain"]);

        // Already fitted: nothing more is added
        fireEvent.click(screen.getByRole("button", { name: "Fit to map" }));
        expect(await screen.findByText("Fit to map: it already sits where the density is highest nearby.")).toBeInTheDocument();
        expect(steps()).toEqual(["model", "chain"]);
        fireEvent.click(screen.getByRole("button", { name: "Undo" }));
        expect(steps()).toEqual(["model"]);
    });

    it("shows the angular distribution of the particles refined with the map", async () => {
        serviceMocks.fetchProjectProjectionAlignedSets.mockResolvedValue([
            { protocolId: "8", protocolLabel: "older refine", outputName: "outputParticles", className: "SetOfParticles", size: 900 },
            { protocolId: "2", protocolLabel: "this refine", outputName: "outputParticles", className: "SetOfParticles", size: 1200 },
        ]);
        serviceMocks.fetchAngularDistribution.mockResolvedValue({
            protocolId: "2", outputName: "outputParticles", regionCount: 2000,
            directions: [[0, 0, 1], [0, 1, 0]], counts: [700, 500],
            particleCount: 1200, skippedCount: 0, maxCount: 700, emptyRegionCount: 1998,
        });
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toHaveAttribute("data-angular-directions", "0");
        fireEvent.click(screen.getByRole("button", { name: "Overlays" }));
        await waitFor(() => expect(serviceMocks.fetchProjectProjectionAlignedSets).toHaveBeenCalledWith(1));
        // Nothing is computed until particles are chosen
        expect(serviceMocks.fetchAngularDistribution).not.toHaveBeenCalled();

        await waitFor(() => {
            expect(screen.getByRole("combobox", { name: "Angular distribution" })).not.toHaveAttribute("aria-disabled", "true");
        });
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Angular distribution" }));
        const options = await screen.findAllByRole("option", { hidden: true });
        // The particles of the protocol that made the map come first
        expect(options.map((option) => option.textContent)).toEqual([
            "Hidden",
            "this refine (#2) · outputParticles · 1,200",
            "older refine (#8) · outputParticles · 900",
        ]);
        fireEvent.click(options[1]);

        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-angular-directions", "2");
        });
        expect(serviceMocks.fetchAngularDistribution).toHaveBeenCalledWith(1, "2", "outputParticles");
        expect(screen.getByText(/1,200 particles seen from 2 of 2,000 directions; at most 700 from one/)).toBeInTheDocument();
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-angular-spike-length", "0.4");
    });

    it("colors the surface by the local resolution map of the project", async () => {
        serviceMocks.fetchProjectVolumeOutputs.mockResolvedValue([
            { protocolId: "2", protocolLabel: "this map", outputName: "volumeOutput", className: "SetOfVolumes" },
            { protocolId: "9", protocolLabel: "import volumes", outputName: "outputVolume", className: "Volume" },
            { protocolId: "12", protocolLabel: "local resolution", outputName: "resolution_Volume", className: "Volume" },
        ]);
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Look" }));
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Surface coloring" }));
        fireEvent.click(await screen.findByText("Local resolution", { selector: "li" }));

        // The map named as a resolution map is proposed, and the surface comes again with its values
        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenLastCalledWith(
                1, 2, "volumeOutput", 1,
                expect.objectContaining({
                    colorBy: { protocolId: "12", outputName: "resolution_Volume", volumeId: "0" },
                }),
            );
        });
        expect(serviceMocks.fetchProjectVolumeOutputs).toHaveBeenCalledWith(1);
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-color-mode", "localResolution");
        // The map shown is not offered to color itself
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Resolution map" }));
        expect(await screen.findByText("import volumes (#9) · outputVolume", { selector: "li" })).toBeInTheDocument();
        expect(screen.queryByText("this map (#2) · volumeOutput", { selector: "li" })).not.toBeInTheDocument();
    });

    it("follows the contour slider with a surface computed in the browser", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toBeInTheDocument();
        expect(serviceMocks.getVolumeData3d).not.toHaveBeenCalled();
        // The API surface of the released level stays pending.
        serviceMocks.getVolumeSurfaceMesh.mockReturnValue(new Promise(() => undefined));

        fireEvent.keyDown(await screen.findByRole("slider", { name: "Contour" }), { key: "ArrowRight" });

        await waitFor(() => {
            expect(serviceMocks.getVolumeData3d).toHaveBeenCalledWith(
                1, 2, "volumeOutput", expect.anything(),
                expect.objectContaining({ maxDim: 128, method: "binning" }),
            );
        });
        await waitFor(() => {
            expect(Number(screen.getByTestId("mock-mesh-volume").getAttribute("data-preview-triangles"))).toBeGreaterThan(0);
        });
    });

    it("draws an inner surface and makes the outer one see-through", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toBeInTheDocument();

        fireEvent.click(await screen.findByLabelText("Inner surface"));

        expect(await screen.findByRole("slider", { name: "Inner contour" })).toBeInTheDocument();
        expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-opacity", "0.4");
        await waitFor(() => {
            expect(Number(screen.getByTestId("mock-mesh-volume").getAttribute("data-inner-triangles"))).toBeGreaterThan(0);
        });
        fireEvent.click(screen.getByLabelText("Inner surface"));
        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-inner-triangles", "0");
        });
        // Without the inner surface, the outer one is as solid as before.
        await waitFor(() => {
            expect(screen.getByTestId("mock-mesh-volume")).toHaveAttribute("data-opacity", "1");
        });
    });

    it("saves the 3D view as a PNG at the chosen resolution", async () => {
        const createObjectURL = vi.fn(() => "blob:volume");
        Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("mock-mesh-volume")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Save 3D image" }));
        const dialog = await screen.findByRole("dialog", { name: "Save 3D image" });
        fireEvent.mouseDown(within(dialog).getByRole("combobox"));
        fireEvent.click(await screen.findByText("Print (×4)", { selector: "li" }));
        fireEvent.click(within(dialog).getByLabelText("Transparent background"));
        fireEvent.click(within(dialog).getByRole("button", { name: "Save PNG" }));

        await waitFor(() => expect(click).toHaveBeenCalled());
        expect(meshCapture).toHaveBeenCalledWith({ scale: 4, transparent: true });
        expect(createObjectURL).toHaveBeenCalled();
        click.mockRestore();
    });

    it("switches to metadata mode when metadata is available", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Metadata" }));

        expect(
            await screen.findByText("Mock MetadataViewer volumeOutput (SetOfVolumes)"),
        ).toBeInTheDocument();
    });

    it("loads a robust histogram view when opening the histogram tab", async () => {
        serviceMocks.getVolumeHistogram.mockResolvedValueOnce({
            binEdges: [0, 1, 2, 1000],
            counts: [1000, 1000, 1],
        });

        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Histogram" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeHistogram).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
            );
        });

        const plot = await screen.findByTestId("mock-plotly");
        expect(screen.getByText("bar")).toBeInTheDocument();
        expect(JSON.parse(plot.getAttribute("data-x-values") || "[]")).toEqual([0.5, 1.5]);
        expect(JSON.parse(plot.getAttribute("data-width-values") || "[]")).toEqual([1, 1]);

        const range = JSON.parse(plot.getAttribute("data-x-range") || "null");
        expect(range[0]).toBeLessThan(0.5);
        expect(range[1]).toBeGreaterThan(1.5);
        expect(range[1]).toBeLessThan(10);
    });

    it("switches from triple slices to single slices and requests the current slice", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        expect(await screen.findByText("Y (XZ)")).toBeInTheDocument();
        expect(screen.getByText("Z (XY)")).toBeInTheDocument();
        expect(screen.getByText("X (YZ)")).toBeInTheDocument();

        const initialCalls = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length).toBeGreaterThan(
                initialCalls,
            );
        });

        const calls = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls;
        const lastCall = calls[calls.length - 1];

        expect(lastCall[0]).toBe(1);
        expect(lastCall[1]).toBe(2);
        expect(lastCall[2]).toBe("volumeOutput");
        expect(lastCall[3]).toBe(1);
        expect(lastCall[4]).toBe(2);
        expect(lastCall[5]).toMatchObject({
            axis: "z",
            cmap: "gray",
        });
    });

    it("steps each orthogonal plane with the wheel and keyboard", async () => {
        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        await waitFor(() => {
            expect(zView).toHaveAttribute("aria-valuetext", "3 of 5");
        });

        await waitFor(() => {
            const readyCall = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.find((call) => call[4] === 2 && call[5]?.axis === "z");
            expect(readyCall).toBeTruthy();
        });

        fireEvent.wheel(zView, { deltaY: 100 });

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                3,
                expect.objectContaining({ axis: "z" }),
            );
        });

        expect(zView).toHaveAttribute("aria-valuetext", "4 of 5");

        const zCenterCallsBeforeReturn = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.filter((call) => call[4] === 2 && call[5]?.axis === "z").length;

        fireEvent.keyDown(zView, { key: "ArrowLeft" });

        await waitFor(() => {
            expect(zView).toHaveAttribute("aria-valuetext", "3 of 5");
        });

        await new Promise((resolve) => window.setTimeout(resolve, 30));
        const zCenterCallsAfterReturn = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.filter((call) => call[4] === 2 && call[5]?.axis === "z").length;
        expect(zCenterCallsAfterReturn).toBe(zCenterCallsBeforeReturn);
    });

    it("prefetches neighboring Z slices in the background and reuses them without a real fetch", async () => {
        serviceMocks.fetchVolumeSlicesBatch.mockImplementation(
            async (
                _projectId: number,
                _protocolId: number,
                _outputName: string,
                _volumeId: number,
                opts: { items: Array<{ axis: string; index: number }> },
            ) => ({
                volumeId: "1",
                fmt: "webp",
                items: (opts.items ?? []).map((item) => ({
                    axis: item.axis,
                    index: item.index,
                    contentType: "image/webp",
                    dataUrl: `data:image/webp;base64,PREFETCHED-${item.axis}-${item.index}`,
                })),
                errors: [],
            }),
        );

        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        await waitFor(() => {
            expect(zView).toHaveAttribute("aria-valuetext", "3 of 5");
        });

        // The prefetch is debounced. On a loaded machine it may also fire
        // once around the first slice (0) before the view settles on the
        // center, so look at every Z batch, not only the first one.
        const prefetchedZ = () =>
            new Set(
                serviceMocks.fetchVolumeSlicesBatch.mock.calls.flatMap((call) =>
                    ((call[4]?.items ?? []) as Array<{ axis: string; index: number }>)
                        .filter((item) => item.axis === "z")
                        .map((item) => item.index),
                ),
            );

        // Center default is index 2 (of 5) -- neighbors -2/-1/1/2 -> 0/1/3/4.
        await waitFor(() => {
            expect([...prefetchedZ()]).toEqual(expect.arrayContaining([0, 1, 3, 4]));
        });
        serviceMocks.fetchVolumeSliceObjectUrl.mockClear();

        fireEvent.wheel(zView, { deltaY: 100 });

        await waitFor(() => {
            expect(zView).toHaveAttribute("aria-valuetext", "4 of 5");
        });

        // Give any (incorrect) real fetch a chance to fire before asserting
        // it never did -- index 3 was already warmed by the prefetch above.
        await new Promise((resolve) => window.setTimeout(resolve, 30));

        expect(
            serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.some(
                (call) => call[4] === 3 && call[5]?.axis === "z",
            ),
        ).toBe(false);
    });

    it("moves the synchronized MPR crosshair by clicking an orthogonal view", async () => {
        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        vi.spyOn(zView, "getBoundingClientRect").mockReturnValue({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 700,
            bottom: 600,
            width: 700,
            height: 600,
            toJSON: () => ({}),
        });

        fireEvent.click(zView, { clientX: 600, clientY: 500 });

        expect(screen.getByRole("application", { name: "X (YZ) slice view" })).toHaveAttribute("aria-valuetext", "6 of 7");
        expect(screen.getByRole("application", { name: "Y (XZ) slice view" })).toHaveAttribute("aria-valuetext", "5 of 6");

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                5,
                expect.objectContaining({ axis: "x" }),
            );
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                4,
                expect.objectContaining({ axis: "y" }),
            );
        });
    });

    it("measures physical distance on an orthogonal slice without moving the crosshair", async () => {
        serviceMocks.getVolumeInfo.mockResolvedValue({
            ...makeInfo(1),
            samplingRate: 99,
            voxelSize: [2, 3, 4],
        });
        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        const yView = screen.getByRole("application", { name: "Y (XZ) slice view" });
        expect(yView).toHaveAttribute("aria-valuetext", "3 of 6");

        vi.spyOn(zView, "getBoundingClientRect").mockReturnValue({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 700,
            bottom: 600,
            width: 700,
            height: 600,
            toJSON: () => ({}),
        });

        fireEvent.click(screen.getByRole("button", { name: "Measure distance" }));
        fireEvent.pointerDown(zView, { button: 0, pointerId: 7, clientX: 0, clientY: 0 });
        fireEvent.pointerMove(zView, { pointerId: 7, clientX: 350, clientY: 480 });
        fireEvent.pointerUp(zView, { button: 0, pointerId: 7, clientX: 350, clientY: 480 });

        expect(screen.getByText("13.4 Å")).toBeInTheDocument();
        expect(yView).toHaveAttribute("aria-valuetext", "3 of 6");
    });

    it("draws the lines over the slices of a small volume at a fixed width on screen", async () => {
        serviceMocks.getVolumeInfo.mockResolvedValue({ ...makeInfo(1), samplingRate: 99, voxelSize: [2, 3, 4] });
        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        vi.spyOn(zView, "getBoundingClientRect").mockReturnValue({
            x: 0, y: 0, left: 0, top: 0, right: 700, bottom: 600, width: 700, height: 600, toJSON: () => ({}),
        });
        fireEvent.click(screen.getByRole("button", { name: "Measure distance" }));
        fireEvent.pointerDown(zView, { button: 0, pointerId: 7, clientX: 0, clientY: 0 });
        fireEvent.pointerMove(zView, { pointerId: 7, clientX: 350, clientY: 480 });
        fireEvent.pointerUp(zView, { button: 0, pointerId: 7, clientX: 350, clientY: 480 });
        await screen.findByText("13.4 Å");

        // A 7 x 6 slice: a width in image units of one pixel was a hundred pixels on screen
        const lines = Array.from(zView.querySelectorAll("line"));
        expect(lines.length).toBeGreaterThanOrEqual(4);
        for (const line of lines) {
            expect(line).toHaveAttribute("vector-effect", "non-scaling-stroke");
            expect(Number(line.getAttribute("stroke-width"))).toBeLessThanOrEqual(10);
        }
        expect(zView.querySelectorAll("circle")).toHaveLength(0);
    });

    it("synchronizes zoom and pan across orthogonal slice views", async () => {
        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        const yView = screen.getByRole("application", { name: "Y (XZ) slice view" });
        const xView = screen.getByRole("application", { name: "X (YZ) slice view" });
        const readViewBox = (view: Element) =>
            (view.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);

        expect(readViewBox(zView)).toEqual([0, 0, 7, 6]);
        expect(readViewBox(yView)).toEqual([0, 0, 7, 5]);
        expect(readViewBox(xView)).toEqual([0, 0, 5, 6]);
        await waitFor(() => {
            expect(zView).toHaveAttribute("aria-valuetext", "3 of 5");
        });

        vi.spyOn(zView, "getBoundingClientRect").mockReturnValue({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 700,
            bottom: 600,
            width: 700,
            height: 600,
            toJSON: () => ({}),
        });

        fireEvent.wheel(zView, { ctrlKey: true, deltaY: -100, clientX: 350, clientY: 300 });

        const zoomedZ = readViewBox(zView);
        const zoomedY = readViewBox(yView);
        const zoomedX = readViewBox(xView);
        expect(zoomedZ[2]).toBeLessThan(7);
        expect(zoomedZ[3]).toBeLessThan(6);
        expect(zoomedY[2]).toBeLessThan(7);
        expect(zoomedY[3]).toBeLessThan(5);
        expect(zoomedX[2]).toBeLessThan(5);
        expect(zoomedX[3]).toBeLessThan(6);
        expect(zView).toHaveAttribute("aria-valuetext", "3 of 5");

        fireEvent.pointerDown(zView, {
            button: 0,
            ctrlKey: true,
            pointerId: 9,
            clientX: 350,
            clientY: 300,
        });
        fireEvent.pointerMove(zView, {
            ctrlKey: true,
            pointerId: 9,
            clientX: 420,
            clientY: 360,
        });
        fireEvent.pointerUp(zView, {
            button: 0,
            ctrlKey: true,
            pointerId: 9,
            clientX: 420,
            clientY: 360,
        });

        expect(readViewBox(zView)).not.toEqual(zoomedZ);
        expect(readViewBox(yView)).not.toEqual(zoomedY);
        expect(readViewBox(xView)).not.toEqual(zoomedX);

        fireEvent.click(screen.getByRole("button", { name: "Reset orthogonal zoom and pan" }));

        expect(readViewBox(zView)).toEqual([0, 0, 7, 6]);
        expect(readViewBox(yView)).toEqual([0, 0, 7, 5]);
        expect(readViewBox(xView)).toEqual([0, 0, 5, 6]);
    });

    it("focuses an orthogonal plane and restores all views with Escape", async () => {
        renderViewer();

        const zView = await screen.findByRole("application", { name: "Z (XY) slice view" });
        fireEvent.doubleClick(zView);

        expect(screen.getByRole("application", { name: "Z (XY) slice view" })).toBeVisible();
        expect(screen.queryByRole("application", { name: "Y (XZ) slice view" })).not.toBeInTheDocument();
        expect(screen.queryByRole("application", { name: "X (YZ) slice view" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Restore 3 views" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Restore 3 views" }));
        expect(await screen.findByRole("application", { name: "Y (XZ) slice view" })).toBeVisible();

        fireEvent.click(screen.getByRole("button", { name: "Maximize Z (XY) view" }));
        fireEvent.keyDown(window, { key: "Escape" });

        expect(screen.getByRole("application", { name: "Y (XZ) slice view" })).toBeVisible();
        expect(screen.getByRole("application", { name: "Z (XY) slice view" })).toBeVisible();
        expect(screen.getByRole("application", { name: "X (YZ) slice view" })).toBeVisible();
        expect(screen.queryByRole("button", { name: "Restore 3 views" })).not.toBeInTheDocument();
    });

    it("changes axis in single-slice mode and requests the correct slice axis", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled();
        });

        const beforeAxisChange = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "X" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length).toBeGreaterThan(
                beforeAxisChange,
            );
        });

        const calls = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls;
        const xAxisCalls = calls.filter(
            (call) => call[3] === 1 && call[5]?.axis === "x",
        );

        expect(xAxisCalls.length).toBeGreaterThan(0);

        const lastXAxisCall = xAxisCalls[xAxisCalls.length - 1];
        expect(lastXAxisCall[5]).toMatchObject({
            axis: "x",
            cmap: "gray",
        });
    });

    it("leaves the intensity window of the slices to the server, which smooths them", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        await waitFor(() => {
            const axes = new Set(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.map((call) => call[5]?.axis));
            expect(axes).toEqual(new Set(["x", "y", "z"]));
        });

        for (const call of serviceMocks.fetchVolumeSliceObjectUrl.mock.calls) {
            expect(call[5]?.windowMin).toBeUndefined();
            expect(call[5]?.windowMax).toBeUndefined();
        }
    });

    it("reloads surface mesh after changing quality", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                expect.objectContaining({
                    maxDim: 256,
                    method: "stride",
                }),
            );
        });

        fireEvent.click(screen.getByRole("button", { name: "Data" }));
        const qualitySelect = screen.getByRole("combobox", { name: "3D quality" });
        fireEvent.mouseDown(qualitySelect);
        fireEvent.click(
            await screen.findByText("Fast", { selector: "li" }),
        );

        fireEvent.click(
            screen.getByRole("button", { name: "Reload data" }),
        );

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenLastCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                expect.objectContaining({
                    maxDim: 128,
                    method: "stride",
                }),
            );
        });
    });

    it("shows a histogram error when histogram loading fails", async () => {
        serviceMocks.getVolumeHistogram.mockRejectedValueOnce(
            new Error("Histogram failed"),
        );

        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Histogram" }));

        await waitFor(() => {
            expect(screen.getByText("Histogram failed")).toBeInTheDocument();
        });
    });

    it("disables metadata mode when project and protocol ids are not numeric", async () => {
        renderViewerWithInvalidMetadataIds();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        const metadataButton = screen.getByRole("button", { name: "Metadata" });
        expect(metadataButton).toBeDisabled();
    });

    it("keeps metadata mode disabled when project and protocol ids are not numeric", async () => {
        renderViewerWithInvalidMetadataIds();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        const metadataButton = screen.getByRole("button", { name: "Metadata" });
        expect(metadataButton).toBeDisabled();
    });

    it("changes the single-slice colormap and refetches the slice", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled();
        });

        const beforeChange = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "Look" }));

        const colormapSelect = screen.getAllByRole("combobox")[0];
        fireEvent.mouseDown(colormapSelect);

        fireEvent.click(await screen.findByText("magma"));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length).toBeGreaterThan(
                beforeChange,
            );
        });

        const calls = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls;
        const lastCall = calls[calls.length - 1];

        expect(lastCall[5]).toMatchObject({
            axis: "z",
            cmap: "magma",
        });
    });

    it("folds the color overlay of the slices and says when it is on", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Look" }));
        expect(screen.queryByRole("combobox", { name: "Slice color overlay" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Color overlay" }));
        fireEvent.mouseDown(screen.getByRole("combobox", { name: "Slice color overlay" }));
        fireEvent.click(await screen.findByText("density", { selector: "li" }));
        fireEvent.click(screen.getByRole("button", { name: "Color overlay" }));

        expect(screen.getByRole("button", { name: "Color overlay" })).toHaveAttribute("aria-expanded", "false");
        expect(screen.getByText("density", { selector: "p" })).toBeInTheDocument();
    });

    it("toggles sharpen without refetching the slice", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled();
        });

        const callCount = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "Look" }));
        fireEvent.click(screen.getByRole("button", { name: "on" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length).toBe(callCount);
        });
    });

    it("changes brightness and contrast without refetching the slice", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled();
        });

        const callCount = serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "Look" }));

        const sliders = screen.getAllByRole("slider");
        fireEvent.keyDown(sliders[0], { key: "ArrowRight" });
        fireEvent.keyDown(sliders[1], { key: "ArrowRight" });

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl.mock.calls.length).toBe(callCount);
        });
    });

    it("toggles play and pause rotation in 3D mode", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalled();
        });

        fireEvent.click(getButtonFromTestId("play-icon"));
        expect(screen.getByTestId("pause-icon")).toBeInTheDocument();

        fireEvent.click(getButtonFromTestId("pause-icon"));
        expect(screen.getByTestId("play-icon")).toBeInTheDocument();
    });

    it("opens a help popover from the controls panel", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(getNthButtonFromTestId("help-icon", 0));

        // A readable title, then each choice in bold with what it does
        const popover = await screen.findByRole("presentation");
        expect(within(popover).getByText("Layout")).toBeInTheDocument();
        expect(within(popover).getByText("3 Views", { selector: "strong" })).toBeInTheDocument();
        expect(within(popover).getByText(/the Z, Y and X slices at once/)).toBeInTheDocument();
    });

    it("changes interpolation in single-slice mode", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled();
        });

        fireEvent.click(screen.getByRole("button", { name: "Look" }));

        fireEvent.mouseDown(
            screen.getByRole("combobox", { name: "Slice interpolation" }),
        );

        fireEvent.click(
            await screen.findByText("nearest", {
                selector: '[role="option"]',
            }),
        );

        await waitFor(() => {
            expect(screen.getAllByText("nearest").length).toBeGreaterThan(0);
        });
    });

    it("resets zoom with Fit + reset pan in single-slice mode", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "single" }));

        await waitFor(() => {
            expect(serviceMocks.fetchVolumeSliceObjectUrl).toHaveBeenCalled();
        });

        const viewer = screen.getByTitle("Wheel: zoom | Ctrl+drag: pan | Double-click: fit");

        fireEvent.wheel(viewer, { deltaY: -100 });

        await waitFor(() => {
            expect(screen.getAllByText("110%").length).toBeGreaterThan(0);
        });

        fireEvent.click(screen.getByRole("button", { name: "Fit + reset pan" }));

        await waitFor(() => {
            expect(screen.getAllByText("100%").length).toBeGreaterThan(0);
        });
    });

    it("reloads surface mesh after changing method3d", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                expect.objectContaining({
                    maxDim: 256,
                    method: "stride",
                }),
            );
        });

        fireEvent.click(screen.getByRole("button", { name: "Data" }));
        const methodSelect = screen.getByRole("combobox", { name: "3D downsampling method" });

        fireEvent.mouseDown(methodSelect);

        fireEvent.click(
            await screen.findByText("binning", { selector: "li" }),
        );

        fireEvent.click(screen.getByRole("button", { name: "Reload data" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenLastCalledWith(
                1,
                2,
                "volumeOutput",
                1,
                expect.objectContaining({
                    maxDim: 256,
                    method: "binning",
                }),
            );
        });
    });

    it("stops auto-rotation when leaving 3D mode", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalled();
        });

        fireEvent.click(getButtonFromTestId("play-icon"));
        expect(screen.getByTestId("pause-icon")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Slices" }));
        expect(screen.queryByTestId("pause-icon")).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(await screen.findByTestId("play-icon")).toBeInTheDocument();
    });

    it("returns from Metadata back to Slices", async () => {
        renderViewer();

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Metadata" }));
        expect(
            await screen.findByText("Mock MetadataViewer volumeOutput (SetOfVolumes)"),
        ).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Slices" }));

        expect(await screen.findByText("Y (XZ)")).toBeInTheDocument();
        expect(screen.queryByText("Mock MetadataViewer volumeOutput (SetOfVolumes)")).not.toBeInTheDocument();
    });
    it("does not start 3D work while the viewer is inactive", async () => {
        const { rerender } = render(<VolumeViewer projectId={1} protocolId={2} outputName="volumeOutput" pointerClass="SetOfVolumes" active={false} />);

        expect(await screen.findByText("Vol A")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        await new Promise((resolve) => window.setTimeout(resolve, 50));
        expect(serviceMocks.fetchVolumeSliceObjectUrl).not.toHaveBeenCalled();
        expect(serviceMocks.getVolumeSurfaceMesh).not.toHaveBeenCalled();

        rerender(<VolumeViewer projectId={1} protocolId={2} outputName="volumeOutput" pointerClass="SetOfVolumes" active />);

        await waitFor(() => {
            expect(serviceMocks.getVolumeSurfaceMesh).toHaveBeenCalled();
        });
    });
});
