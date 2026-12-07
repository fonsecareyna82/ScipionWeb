import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const serviceMocks = vi.hoisted(() => ({
    listCoords3dTomograms: vi.fn(),
    fetchCoords3dForTomogram: vi.fn(),
    fetchCoords3dTomogramSliceObjectUrl: vi.fn(),
    fetchCoords3dTomogramGallery: vi.fn(),
    createCoords3dOutputFromPoints: vi.fn(),
}));


const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    error: vi.fn(),
}));

vi.mock("@/ProjectServiceContext", () => ({
    useProjectService: () => serviceMocks,
}));

vi.mock("react-hot-toast", () => ({
    default: toastMock,
}));

vi.mock("lucide-react", async () => {
    const actual = await vi.importActual<Record<string, unknown>>("lucide-react");

    return {
        ...actual,
        HelpCircle: (props: Record<string, unknown>) => (
            <svg data-testid="help-icon" {...props} />
        ),
    };
});

vi.mock("three/examples/jsm/controls/OrbitControls.js", () => ({
    OrbitControls: class {
        enableDamping = true;
        dampingFactor = 0.08;
        rotateSpeed = 0.8;
        zoomSpeed = 0.9;
        panSpeed = 0.8;
        screenSpacePanning = true;
        target = { set: vi.fn() };
        update = vi.fn();
        dispose = vi.fn();
        constructor() { }
    },
}));

vi.mock("../../analyze/metadata-viewer", () => ({
    MetadataViewer: ({ outputName }: { outputName: string }) => (
        <div>Mock MetadataViewer {outputName}</div>
    ),
}));

vi.mock("three", () => {
    class Vector3 {
        x: number;
        y: number;
        z: number;
        constructor(x = 0, y = 0, z = 0) {
            this.x = x;
            this.y = y;
            this.z = z;
        }
        set(x: number, y: number, z: number) {
            this.x = x;
            this.y = y;
            this.z = z;
            return this;
        }
        copy(v: Vector3) {
            this.x = v.x;
            this.y = v.y;
            this.z = v.z;
            return this;
        }
        clone() {
            return new Vector3(this.x, this.y, this.z);
        }
    }

    class Vector2 {
        x: number;
        y: number;
        constructor(x = 0, y = 0) {
            this.x = x;
            this.y = y;
        }
    }

    class Color {
        r = 1;
        g = 1;
        b = 1;
        value: unknown;
        constructor(value?: unknown) {
            this.value = value;
        }
        set(value: unknown) {
            this.value = value;
            return this;
        }
        setHSL() {
            return this;
        }
        clone() {
            return new Color(this.value);
        }
        lerp() {
            return this;
        }
    }

    class Object3D {
        children: Object3D[] = [];
        position = new Vector3();
        rotation = new Vector3();
        scale = new Vector3(1, 1, 1);
        visible = true;
        renderOrder = 0;
        add(...objs: Object3D[]) {
            this.children.push(...objs);
        }
        clear() {
            this.children = [];
        }
        traverse(cb: (obj: Object3D) => void) {
            cb(this);
            this.children.forEach((c) => c.traverse(cb));
        }
        localToWorld(v: Vector3) {
            return v;
        }
    }

    class Group extends Object3D { }
    class Scene extends Object3D { }
    class AmbientLight extends Object3D { }
    class DirectionalLight extends Object3D { }

    class PerspectiveCamera extends Object3D {
        aspect = 1;
        updateProjectionMatrix() { }
    }

    class BufferAttribute {
        array: unknown;
        itemSize: number;
        constructor(array: unknown, itemSize: number) {
            this.array = array;
            this.itemSize = itemSize;
        }
    }

    class BufferGeometry {
        attributes: Record<string, unknown> = {};
        boundingSphere: unknown = null;
        setAttribute(name: string, attr: unknown) {
            this.attributes[name] = attr;
            return this;
        }
        setFromPoints() {
            return this;
        }
        computeBoundingSphere() { }
        dispose() { }
    }

    class Sphere {
        constructor(
            public center: Vector3,
            public radius: number,
        ) { }
    }

    class Material {
        opacity = 1;
        transparent = false;
        color = new Color();
        map: unknown = null;
        needsUpdate = false;
        dispose() { }
    }

    class LineBasicMaterial extends Material {
        constructor(params: Record<string, unknown> = {}) {
            super();
            Object.assign(this, params);
        }
    }

    class MeshBasicMaterial extends Material {
        side: unknown;
        depthWrite = false;
        depthTest = false;
        constructor(params: Record<string, unknown> = {}) {
            super();
            Object.assign(this, params);
            this.color = new Color(params.color);
        }
    }

    class MeshPhongMaterial extends Material {
        constructor(params: Record<string, unknown> = {}) {
            super();
            Object.assign(this, params);
            this.color = new Color(params.color);
        }
    }

    class PointsMaterial extends Material {
        size = 1;
        sizeAttenuation = false;
        vertexColors = false;
        alphaTest = 0;
        constructor(params: Record<string, unknown> = {}) {
            super();
            Object.assign(this, params);
        }
    }

    class Mesh extends Object3D {
        geometry: any;
        material: any;
        constructor(geometry: unknown, material: unknown) {
            super();
            this.geometry = geometry;
            this.material = material;
        }
    }

    class Points extends Object3D {
        geometry: any;
        material: any;
        constructor(geometry: unknown, material: unknown) {
            super();
            this.geometry = geometry;
            this.material = material;
        }
    }

    class Line extends Object3D {
        geometry: any;
        material: any;
        constructor(geometry: unknown, material: unknown) {
            super();
            this.geometry = geometry;
            this.material = material;
        }
    }

    class LineSegments extends Line { }

    class BoxGeometry {
        dispose() { }
    }

    class PlaneGeometry {
        dispose() { }
    }

    class SphereGeometry {
        dispose() { }
    }

    class EdgesGeometry {
        dispose() { }
        constructor(_: unknown) { }
    }

    class Texture {
        colorSpace: unknown;
        minFilter: unknown;
        magFilter: unknown;
        wrapS: unknown;
        wrapT: unknown;
        generateMipmaps = false;
        center = { set: vi.fn() };
        rotation = 0;
        needsUpdate = false;
        dispose() { }
    }

    class CanvasTexture extends Texture {
        constructor(_: unknown) {
            super();
        }
    }

    class TextureLoader {
        load(
            _url: string,
            onLoad?: (texture: Texture) => void,
            _onProgress?: unknown,
            _onError?: unknown,
        ) {
            onLoad?.(new Texture());
        }
    }

    class WebGLRenderer {
        domElement = document.createElement("canvas");
        outputColorSpace: unknown;
        setPixelRatio() { }
        setClearColor() { }
        setSize() { }
        render() { }
        dispose() { }
    }

    class Raycaster {
        params: Record<string, unknown> = {};
        setFromCamera() { }
        intersectObject() {
            return [];
        }
    }

    return {
        Vector3,
        Vector2,
        Color,
        Object3D,
        Group,
        Scene,
        AmbientLight,
        DirectionalLight,
        PerspectiveCamera,
        BufferAttribute,
        BufferGeometry,
        Sphere,
        LineBasicMaterial,
        MeshBasicMaterial,
        MeshPhongMaterial,
        PointsMaterial,
        Mesh,
        Points,
        Line,
        LineSegments,
        BoxGeometry,
        PlaneGeometry,
        SphereGeometry,
        EdgesGeometry,
        Texture,
        CanvasTexture,
        TextureLoader,
        WebGLRenderer,
        Raycaster,
        SRGBColorSpace: "srgb",
        LinearFilter: "linear",
        ClampToEdgeWrapping: "clamp",
        DoubleSide: "double",
    };
});

import Coords3dViewer from "../../analyze/coords3d-viewer";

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

function makeTomograms() {
    return [
        {
            tomoId: "t1",
            label: "Tomo A",
            dims: [100, 80, 60],
            nCoords: 3,
        },
        {
            tomoId: "t2",
            label: "Tomo B",
            dims: [90, 70, 50],
            nCoords: 1,
        },
    ];
}

function makeCoordsForTomogram(tomoId: string) {
    if (tomoId === "t2") {
        return {
            tomoId: "t2",
            coords: [
                {
                    id: "p4",
                    x: 8,
                    y: 10,
                    z: 12,
                    classId: "C",
                    score: 0.3,
                },
            ],
        };
    }

    return {
        tomoId: "t1",
        coords: [
            {
                id: "p1",
                x: 10,
                y: 20,
                z: 30,
                classId: "A",
                score: 0.1,
            },
            {
                id: "p2",
                x: 14,
                y: 24,
                z: 34,
                classId: "B",
                score: 0.5,
            },
            {
                id: "p3",
                x: 18,
                y: 28,
                z: 38,
                classId: "A",
                score: 0.9,
            },
        ],
    };
}

function makeSliceUrl(axis: string, index: number) {
    return {
        url: `blob:${axis}-${index}`,
        revoke: vi.fn(),
    };
}

function renderViewer() {
    return render(
        <Coords3dViewer
            projectId={1}
            protocolId={2}
            outputName="coordsOutput"
            hideMetadataAction={false}
        />,
    );
}

function getNthHelpButton(index: number): HTMLButtonElement {
    const icon = screen.getAllByTestId("help-icon")[index];
    const button = icon.closest("button");

    if (!button) {
        throw new Error(`Help button ${index} was not found`);
    }

    return button as HTMLButtonElement;
}

vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
vi.stubGlobal("cancelAnimationFrame", vi.fn());

vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
    return {
        clearRect: vi.fn(),
        createRadialGradient: () => ({
            addColorStop: vi.fn(),
        }),
        beginPath: vi.fn(),
        arc: vi.fn(),
        fill: vi.fn(),
        stroke: vi.fn(),
        fillStyle: "",
        strokeStyle: "",
        lineWidth: 1,
    } as any;
});

describe("Coords3dViewer", () => {
    beforeEach(() => {
        vi.clearAllMocks();

        class ResizeObserverMock {
            observe() { }
            disconnect() { }
            unobserve() { }
        }

        vi.stubGlobal("ResizeObserver", ResizeObserverMock);

        serviceMocks.listCoords3dTomograms.mockResolvedValue(makeTomograms());

        serviceMocks.fetchCoords3dForTomogram.mockImplementation(
            async (
                _projectId: number,
                _protocolId: number,
                _outputName: string,
                tomoId: string,
            ) => makeCoordsForTomogram(String(tomoId)),
        );

        serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mockImplementation(
            async (
                _projectId: number,
                _protocolId: number,
                _outputName: string,
                _tomoId: string,
                sliceIndex: number,
                options?: { axis?: string },
            ) => makeSliceUrl(String(options?.axis ?? "z"), Number(sliceIndex)),
        );

        serviceMocks.createCoords3dOutputFromPoints.mockResolvedValue({ success: true });

        serviceMocks.fetchCoords3dTomogramGallery.mockImplementation(async (...args: any[]) => {
            const payload = args[4];

            return {
                items: payload.points.map((point: { id: string }) => ({
                    id: point.id,
                    dataUrl: `data:image/webp;base64,${point.id}-${payload.view ?? "xy"}`,
                })),
                errors: [],
                boxSize: payload.boxSize,
                size: payload.size,
                format: payload.format,
                view: payload.view ?? "xy",
            };
        });
    });

    it("shows a loading state while tomograms are pending", async () => {
        const deferred = createDeferred<ReturnType<typeof makeTomograms>>();
        serviceMocks.listCoords3dTomograms.mockReturnValueOnce(deferred.promise);

        renderViewer();

        expect(await screen.findByText("Loading tomograms…")).toBeInTheDocument();

        deferred.resolve([]);

        await waitFor(() => {
            expect(
                screen.getByText("No tomograms for this coordinates set."),
            ).toBeInTheDocument();
        });
    });

    it("shows an error when tomograms loading fails", async () => {
        serviceMocks.listCoords3dTomograms.mockRejectedValueOnce(
            new Error("Tomograms failed"),
        );

        renderViewer();

        await waitFor(() => {
            expect(screen.getByText("Tomograms failed")).toBeInTheDocument();
        });
    });

    it("shows the empty state when no tomograms are returned", async () => {
        serviceMocks.listCoords3dTomograms.mockResolvedValueOnce([]);

        renderViewer();

        await waitFor(() => {
            expect(
                screen.getByText("No tomograms for this coordinates set."),
            ).toBeInTheDocument();
        });
    });

    it("clears the error of a tomogram when going back to one already loaded", async () => {
        serviceMocks.fetchCoords3dForTomogram.mockImplementation(
            async (_projectId: number, _protocolId: number, _outputName: string, tomoId: string) => {
                if (String(tomoId) === "t2") throw new Error("Coordinates of Tomo B failed");
                return makeCoordsForTomogram(String(tomoId));
            },
        );

        renderViewer();
        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByText("Tomo B"));
        expect(await screen.findByText("Coordinates of Tomo B failed")).toBeInTheDocument();

        fireEvent.click(screen.getByText("Tomo A"));
        await waitFor(() => {
            expect(screen.queryByText("Coordinates of Tomo B failed")).not.toBeInTheDocument();
        });
        expect(screen.getByText("Total 3")).toBeInTheDocument();
    });

    it("auto-selects the first tomogram and loads its coordinates and Z slice", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dForTomogram).toHaveBeenCalledWith(
                1,
                2,
                "coordsOutput",
                "t1",
            );
        });

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl).toHaveBeenCalledWith(
                1,
                expect.any(Number),
                "coordsOutput",
                "t1",
                30,
                {
                    axis: "z",
                    cmap: "gray",
                    format: "webp",
                    normalize: "minmax",
                    scale: 1,
                    signal: expect.any(AbortSignal),
                },
            );
        });

        expect(screen.getByText("Total 3")).toBeInTheDocument();
        expect(screen.getByText("Single view")).toBeInTheDocument();
    });

    it("filters coordinates by class", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        const classSelect = screen.getByRole("combobox");
        fireEvent.mouseDown(classSelect);
        fireEvent.click(await screen.findByText("A"));

        await waitFor(() => {
            expect(screen.getByText("Shown 2")).toBeInTheDocument();
        });
    });

    it("selects a gallery range, removes it in one action, and supports undo and redo", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Particles" }));

        const firstParticle = await screen.findByRole("button", { name: "Particle 1" });
        const thirdParticle = await screen.findByRole("button", { name: "Particle 3" });

        fireEvent.click(firstParticle);
        fireEvent.click(thirdParticle, { shiftKey: true });

        expect(screen.getByText(/3 selected/)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Remove selected particles" }));

        await waitFor(() => {
            expect(screen.getByText("Total 0")).toBeInTheDocument();
        });

        fireEvent.click(screen.getByRole("button", { name: "Undo" }));

        await waitFor(() => {
            expect(screen.getByText("Total 3")).toBeInTheDocument();
        });

        fireEvent.click(screen.getByRole("button", { name: "Redo" }));

        await waitFor(() => {
            expect(screen.getByText("Total 0")).toBeInTheDocument();
        });
    });

    it("toggles gallery selection and applies delete, undo, and redo hotkeys", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Particles" }));

        const firstParticle = await screen.findByRole("button", { name: "Particle 1" });
        const secondParticle = await screen.findByRole("button", { name: "Particle 2" });

        fireEvent.click(firstParticle);
        fireEvent.click(secondParticle, { ctrlKey: true });
        expect(screen.getByText(/2 selected/)).toBeInTheDocument();

        fireEvent.keyDown(window, { key: "Delete" });
        await waitFor(() => expect(screen.getByText("Total 1")).toBeInTheDocument());

        fireEvent.keyDown(window, { key: "z", ctrlKey: true });
        await waitFor(() => expect(screen.getByText("Total 3")).toBeInTheDocument());

        fireEvent.keyDown(window, { key: "y", ctrlKey: true });
        await waitFor(() => expect(screen.getByText("Total 1")).toBeInTheDocument());
    });

    it("loads XY, XZ, YZ, and triple particle previews through the same batch endpoint", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Particles" }));

        const expectGalleryView = async (view: "xy" | "xz" | "yz" | "triple") => {
            await waitFor(() => {
                expect(serviceMocks.fetchCoords3dTomogramGallery).toHaveBeenCalledWith(
                    1,
                    2,
                    "coordsOutput",
                    "t1",
                    expect.objectContaining({ view }),
                    { signal: expect.any(AbortSignal) },
                );
            });
        };

        await expectGalleryView("xy");
        fireEvent.click(screen.getByRole("button", { name: "XZ particle previews" }));
        await expectGalleryView("xz");
        fireEvent.click(screen.getByRole("button", { name: "YZ particle previews" }));
        await expectGalleryView("yz");
        fireEvent.click(screen.getByRole("button", { name: "Triple particle previews" }));
        await expectGalleryView("triple");
    });

    it("reviews particles with buttons and keyboard while centering all three slice axes", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3 Views" }));
        fireEvent.click(screen.getByRole("button", { name: "Particles" }));

        fireEvent.click(await screen.findByRole("button", { name: "Particle 1" }));
        expect(screen.getByRole("status")).toHaveTextContent("Review · 1 / 3");

        serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mockClear();
        fireEvent.click(screen.getByRole("button", { name: "Next particle" }));

        await waitFor(() => {
            expect(screen.getByRole("status")).toHaveTextContent("Review · 2 / 3");
        });

        await waitFor(() => {
            const calls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls;
            expect(calls.some((call) => call[4] === 34 && call[5]?.axis === "z")).toBe(true);
            expect(calls.some((call) => call[4] === 14 && call[5]?.axis === "x")).toBe(true);
            expect(calls.some((call) => call[4] === 24 && call[5]?.axis === "y")).toBe(true);
        });

        fireEvent.keyDown(window, { key: "End" });
        await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Review · 3 / 3"));

        fireEvent.keyDown(window, { key: "ArrowLeft" });
        await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Review · 2 / 3"));

        fireEvent.keyDown(window, { key: "Home" });
        await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Review · 1 / 3"));
    });

    it("switches to metadata mode", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Metadata" }));

        expect(
            await screen.findByText("Mock MetadataViewer coordsOutput"),
        ).toBeInTheDocument();
    });


    it("opens the help dialog from the filters panel", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(getNthHelpButton(0));

        const dialog = await screen.findByRole("dialog");

        expect(within(dialog).getByText("Layout")).toBeInTheDocument();
        // Each choice in bold with what it does
        expect(within(dialog).getByText("3 Views", { selector: "strong" })).toBeInTheDocument();
        expect(within(dialog).getByText(/the XY, XZ and YZ slices at once/)).toBeInTheDocument();

        fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]);

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
    });
    it("switches from single view to 3 views and loads X/Y slices", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        expect(screen.getByText("Single view")).toBeInTheDocument();

        const beforeCalls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.length;

        fireEvent.click(screen.getByRole("button", { name: "3 Views" }));

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.length).toBeGreaterThan(
                beforeCalls,
            );
        });

        const calls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls;
        const xCalls = calls.filter((call) => call[5]?.axis === "x");
        const yCalls = calls.filter((call) => call[5]?.axis === "y");

        expect(xCalls.length).toBeGreaterThan(0);
        expect(yCalls.length).toBeGreaterThan(0);

        expect(await screen.findByText("3 views")).toBeInTheDocument();
    });

    it("cuts every slice in the browser once the tomogram is here", async () => {
        const width = 100, height = 80, depth = 60;
        (serviceMocks as any).fetchCoords3dTomogramVolume = vi.fn(async () => ({
            width, height, depth, origWidth: width, origHeight: height, origDepth: depth,
            binning: [1, 1, 1], mean: 128, std: 20, low: 28, high: 228,
            data: new Uint8Array(width * height * depth),
        }));
        try {
            renderViewer();
            expect(await screen.findByText("Total 3")).toBeInTheDocument();
            await waitFor(() => {
                expect((serviceMocks as any).fetchCoords3dTomogramVolume).toHaveBeenCalledWith(
                    1, expect.any(Number), "coordsOutput", "t1", expect.objectContaining({ signal: expect.any(AbortSignal) }),
                );
            });

            fireEvent.click(screen.getByRole("button", { name: "3 Views" }));
            const before = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.length;
            const sliders = screen.getAllByRole("slider");
            for (let step = 0; step < 5; step++) {
                fireEvent.keyDown(sliders[0], { key: "ArrowRight" });
                fireEvent.keyDown(sliders[1], { key: "ArrowRight" });
                fireEvent.keyDown(sliders[2], { key: "ArrowRight" });
            }

            await waitFor(() => {
                const images = Array.from(document.querySelectorAll("image"));
                expect(images.length).toBeGreaterThanOrEqual(3);
                expect(images.every((image) => image.getAttribute("href")?.startsWith("blob:"))).toBe(true);
            });
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.length).toBe(before);
        } finally {
            delete (serviceMocks as any).fetchCoords3dTomogramVolume;
        }
    });

    it("keeps the slice info on one line whatever slice is shown", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        const [zSlider] = screen.getAllByRole("slider");
        for (let step = 0; step < 4; step++) {
            fireEvent.keyDown(zSlider, { key: "ArrowRight" });
            // The item stays (also with no points in the slice): the bar never changes its lines.
            expect(screen.getByText("Slice points:")).toBeInTheDocument();
        }
        const bar = screen.getByText("Slice points:").closest("div")?.parentElement as HTMLElement;
        expect(getComputedStyle(bar).flexWrap).toBe("nowrap");
    });

    it("moves the X and Y slice sliders in 3-views mode", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3 Views" }));

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl).toHaveBeenCalled();
        });

        const beforeCalls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.length;
        const sliders = screen.getAllByRole("slider");

        fireEvent.keyDown(sliders[1], { key: "ArrowRight" });
        fireEvent.keyDown(sliders[2], { key: "ArrowRight" });

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.length).toBeGreaterThan(
                beforeCalls,
            );
        });

        const calls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls;
        const xCalls = calls.filter((call) => call[5]?.axis === "x");
        const yCalls = calls.filter((call) => call[5]?.axis === "y");

        expect(xCalls.length).toBeGreaterThan(0);
        expect(yCalls.length).toBeGreaterThan(0);
    });

    it("requests a cheap thumbnail while actively dragging the Z slice slider, full resolution once settled", async () => {
        renderViewer();

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl).toHaveBeenCalled();
        });

        serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mockClear();

        const sliders = screen.getAllByRole("slider");
        const zSlider = sliders[0];

        // A real drag (mousedown, no mouseup yet) is required to observe
        // draggingSlice === "z" -- unlike a real browser, MUI's hidden
        // range input (which fireEvent.change/keyDown target) fires
        // onChange and onChangeCommitted together, so those never leave a
        // genuinely "in-progress drag" state to assert against.
        const sliderRoot = zSlider.closest(".MuiSlider-root") as HTMLElement;
        sliderRoot.getBoundingClientRect = () =>
            ({
                left: 0,
                right: 100,
                width: 100,
                top: 0,
                bottom: 10,
                height: 10,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;

        // dims for t1 are [100, 80, 60] -> maxSliceZ = 59; clientX 60/100
        // of the rail maps to slice 35, distinct from the default 30.
        fireEvent.mouseDown(sliderRoot, { button: 0, clientX: 60, clientY: 5 });

        // Only the Z-axis request under test counts: other slice/preload
        // requests can finish or start concurrently, even while dragging Z.
        await waitFor(() => {
            const zDragCalls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.filter(
                (call) => call[5]?.axis === "z" && call[5]?.fast === true,
            );
            expect(zDragCalls.length).toBeGreaterThan(0);
            expect(zDragCalls[zDragCalls.length - 1][5]).toMatchObject({
                axis: "z",
                thumb: 512,
                fast: true,
                quality: 70,
            });
        });

        serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mockClear();

        fireEvent.mouseUp(document);

        await waitFor(() => {
            const zFullCalls = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.filter(
                (call) => call[5]?.axis === "z" && call[5]?.fast !== true,
            );
            expect(zFullCalls.length).toBeGreaterThan(0);
            const settledOptions = zFullCalls[zFullCalls.length - 1][5];
            expect(settledOptions).not.toHaveProperty("thumb");
            expect(settledOptions).not.toHaveProperty("fast");
            expect(settledOptions).not.toHaveProperty("quality");
        });
    });

    it("coalesces rapid Z slider drag ticks into a single chase fetch instead of one per tick", async () => {
        const firstTickGate = createDeferred<void>();

        serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mockImplementation(
            async (
                _projectId: number,
                _protocolId: number,
                _outputName: string,
                _tomoId: string,
                sliceIndex: number,
                options?: { axis?: string },
            ) => {
                // Gate by the REQUESTED slice index, not call order -- the
                // very first call is the auto-select mount fetch (index
                // 30), fired before any drag and never gated by the
                // scrub-busy ref (isDraggingZ is false at that point).
                if (String(options?.axis ?? "z") === "z" && sliceIndex === 35) {
                    await firstTickGate.promise;
                }
                return makeSliceUrl(String(options?.axis ?? "z"), Number(sliceIndex));
            },
        );

        // Filtered to the Z axis only -- the X/Y sliders' own independent
        // neighbor-slice prefetch (debounced, real timers) can legitimately
        // fire background calls for OTHER axes while this test's waitFor
        // calls are polling, which isn't what this test is about.
        const zCalls = () =>
            serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.filter(
                (call) => call[5]?.axis === "z",
            );

        renderViewer();

        await waitFor(() => {
            expect(zCalls()).toHaveLength(1);
        });

        const sliders = screen.getAllByRole("slider");
        const zSlider = sliders[0];
        const sliderRoot = zSlider.closest(".MuiSlider-root") as HTMLElement;
        sliderRoot.getBoundingClientRect = () =>
            ({
                left: 0,
                right: 100,
                width: 100,
                top: 0,
                bottom: 10,
                height: 10,
                x: 0,
                y: 0,
                toJSON: () => ({}),
            }) as DOMRect;

        // dims for t1 are [100, 80, 60] -> maxSliceZ = 59; clientX
        // 60/80/100 of the rail map to slices 35/47/59.
        fireEvent.mouseDown(sliderRoot, { button: 0, clientX: 60, clientY: 5 });

        await waitFor(() => {
            expect(zCalls()).toHaveLength(2);
        });

        // Simulates the rest of a fast drag while the index-35 fetch is
        // still pending -- these must be coalesced, not each firing their
        // own request.
        fireEvent.mouseMove(document, { clientX: 80, clientY: 5, buttons: 1 });
        fireEvent.mouseMove(document, { clientX: 100, clientY: 5, buttons: 1 });

        // The slider handle itself must still track the drag live...
        await waitFor(() => {
            expect(zSlider).toHaveAttribute("aria-valuenow", "59");
        });

        // Only the mount fetch (index 30) and the first tick (index 35)
        // reached the network on the Z axis -- the rest coalesced.
        expect(zCalls()).toHaveLength(2);

        firstTickGate.resolve();

        // Once the in-flight fetch settles, it chases straight to the
        // LATEST position (59, the last tick) -- never 47 along the way.
        await waitFor(() => {
            expect(zCalls()).toHaveLength(3);
        });

        const chaseCallArgs = zCalls()[2];
        expect(Number(chaseCallArgs[4])).toBe(59);
    });

    it("keeps the coordinates following the Z slider with the tomogram hidden behind the synthetic grid", async () => {
        const { container } = renderViewer();
        // Slice 30 is shown first: every particle (z 30, 34, 38) is near it
        const pickableCircles = () => container.querySelectorAll('circle[stroke="transparent"]').length;
        await waitFor(() => expect(pickableCircles()).toBe(3));

        fireEvent.click(screen.getByLabelText("Debug synthetic grid"));
        const sliders = screen.getAllByRole("slider");
        fireEvent.keyDown(sliders[0], { key: "End" });

        // No particle lies within reach of the last slice, though no slice image is asked for any more
        await waitFor(() => expect(pickableCircles()).toBe(0));
    });

    it("draws the slice position lines and the synthetic grid at a fixed width on screen", async () => {
        const { container } = renderViewer();
        const axisLines = () =>
            Array.from(container.querySelectorAll("line")).filter((line) =>
                ["#ef4444", "#22c55e", "#3b82f6"].includes(line.getAttribute("stroke") ?? ""));
        expect(await screen.findByText("Total 3")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "3 Views" }));
        await waitFor(() => expect(axisLines().length).toBeGreaterThan(0));
        fireEvent.click(screen.getByLabelText("Debug synthetic grid"));
        const gridLines = Array.from(container.querySelectorAll('line[stroke="#9ca3af"]'));
        expect(gridLines.length).toBeGreaterThan(0);

        // Widths in tomogram units grew with every voxel of a small tomogram
        for (const line of [...axisLines(), ...gridLines]) {
            expect(line).toHaveAttribute("vector-effect", "non-scaling-stroke");
        }
    });

    it("caches Z slice object URLs so revisiting an index skips a new fetch", async () => {
        renderViewer();

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl).toHaveBeenCalledTimes(1);
        });

        const firstRevoke = await serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock
            .results[0].value.then((result: { revoke: () => void }) => result.revoke);

        // Filtered by the specific index rather than a raw total call
        // count -- the neighbor-slice prefetch (see below) legitimately
        // adds background calls for OTHER nearby indices, which this test
        // isn't about.
        const callsForIndex = (index: number) =>
            serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.filter(
                (call) => call[5]?.axis === "z" && Number(call[4]) === index,
            ).length;

        expect(callsForIndex(30)).toBe(1);

        const sliders = screen.getAllByRole("slider");
        fireEvent.keyDown(sliders[0], { key: "ArrowRight" });

        await waitFor(() => {
            expect(callsForIndex(31)).toBe(1);
        });

        // Move back to the original index, already cached from the first
        // load -- this must be served from the cache, not a new fetch, and
        // the cached entry must not have been revoked in the meantime.
        fireEvent.keyDown(sliders[0], { key: "ArrowLeft" });

        await new Promise((resolve) => window.setTimeout(resolve, 30));

        expect(callsForIndex(30)).toBe(1);
        expect(firstRevoke).not.toHaveBeenCalled();
    });

    it("prefetches neighboring Z slices in the background and reuses them without a real fetch", async () => {
        renderViewer();

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl).toHaveBeenCalledTimes(1);
        });

        // The prefetch is debounced -- wait for it to actually fire.
        await waitFor(() => {
            expect(
                serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.some(
                    (call) => call[5]?.axis === "z" && Number(call[4]) === 28,
                ),
            ).toBe(true);
        });

        const zIndicesFetched = serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls
            .filter((call) => call[5]?.axis === "z")
            .map((call) => Number(call[4]))
            .sort((a, b) => a - b);

        // Default Z index for t1 (dims [100,80,60], round(59/2)) is 30 --
        // neighbors -2/-1/1/2 -> 28/29/31/32, plus the initial mount fetch
        // for 30 itself.
        expect(zIndicesFetched).toEqual([28, 29, 30, 31, 32]);

        serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mockClear();

        const sliders = screen.getAllByRole("slider");
        fireEvent.keyDown(sliders[0], { key: "ArrowRight" });

        await waitFor(() => {
            expect(sliders[0]).toHaveAttribute("aria-valuenow", "31");
        });

        // Give any (incorrect) real fetch a chance to fire before asserting
        // it never did -- index 31 was already warmed by the prefetch above.
        await new Promise((resolve) => window.setTimeout(resolve, 30));

        expect(
            serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock.calls.some(
                (call) => call[5]?.axis === "z" && Number(call[4]) === 31,
            ),
        ).toBe(false);
    });

    it("revokes every cached slice object URL on unmount", async () => {
        const { unmount } = renderViewer();

        await waitFor(() => {
            expect(serviceMocks.fetchCoords3dTomogramSliceObjectUrl).toHaveBeenCalledTimes(1);
        });

        const revoke = await serviceMocks.fetchCoords3dTomogramSliceObjectUrl.mock
            .results[0].value.then((result: { revoke: () => void }) => result.revoke);

        expect(revoke).not.toHaveBeenCalled();
        unmount();
        expect(revoke).toHaveBeenCalledTimes(1);
    });

    it("applies a score-range filter", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        const scoreUpperThumb =
            screen.getByRole(
                "slider",
                {
                    name:
                        "Maximum score",
                },
            );

        await act(async () => {
            scoreUpperThumb.focus();
            fireEvent.keyDown(scoreUpperThumb, { key: "Home" });
        });

        await waitFor(() => {
            expect(screen.getByText("Shown 1")).toBeInTheDocument();
        });
    });

    it("limits the number of shown points with maxPoints", async () => {
        const manyPoints = Array.from({ length: 2001 }, (_, i) => ({
            id: `p-${i}`,
            x: i % 100,
            y: i % 80,
            z: i % 60,
            classId: "A",
            score: (i % 100) / 100,
        }));

        serviceMocks.fetchCoords3dForTomogram.mockImplementationOnce(
            async () => ({
                tomoId: "t1",
                coords: manyPoints,
            }),
        );

        renderViewer();

        expect(await screen.findByText("Total 2,001")).toBeInTheDocument();

        const sliders = screen.getAllByRole("slider");
        const maxPointsSlider = sliders[sliders.length - 1];

        fireEvent.keyDown(maxPointsSlider, { key: "Home" });

        await waitFor(() => {
            expect(screen.getByText("Shown 667")).toBeInTheDocument();
        });
    });

    it("changes brightness and contrast and then resets them", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("tab", { name: "Appearance" }));

        const sliders = screen.getAllByRole("slider");
        const brightnessSlider = sliders[1];
        const contrastSlider = sliders[2];

        expect(brightnessSlider).toHaveAttribute("aria-valuenow", "1");
        expect(contrastSlider).toHaveAttribute("aria-valuenow", "1");

        fireEvent.keyDown(brightnessSlider, { key: "ArrowRight" });
        fireEvent.keyDown(contrastSlider, { key: "ArrowRight" });

        await waitFor(() => {
            expect(brightnessSlider.getAttribute("aria-valuenow")).not.toBe("1");
            expect(contrastSlider.getAttribute("aria-valuenow")).not.toBe("1");
        });

        fireEvent.click(screen.getByRole("button", { name: "Reset" }));

        await waitFor(() => {
            expect(brightnessSlider).toHaveAttribute("aria-valuenow", "1");
            expect(contrastSlider).toHaveAttribute("aria-valuenow", "1");
        });
    });

    it("switches to 3D Map and shows the 3D overlay", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        expect(
            await screen.findByText(/3D map · drag orbit · wheel zoom/i),
        ).toBeInTheDocument();

        expect(
            screen.getByRole("button", { name: "Reset 3D camera" }),
        ).toBeInTheDocument();
    });

    it("clicks the Reset 3D camera button", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));

        const resetButton = await screen.findByRole("button", {
            name: "Reset 3D camera",
        });

        fireEvent.click(resetButton);

        expect(resetButton).toBeInTheDocument();
    });

    it("toggles show slice planes in 3D appearance mode", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(
            await screen.findByText(/3D map · drag orbit · wheel zoom/i),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole("tab", { name: "Appearance" }));

        const showSlicePlanes = screen.getByLabelText("Show slice planes");

        expect(showSlicePlanes).toBeChecked();

        fireEvent.click(showSlicePlanes);
        expect(showSlicePlanes).not.toBeChecked();

        fireEvent.click(showSlicePlanes);
        expect(showSlicePlanes).toBeChecked();
    });

    it("toggles show volume box and show axes in 3D appearance mode", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(
            await screen.findByText(/3D map · drag orbit · wheel zoom/i),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole("tab", { name: "Appearance" }));

        const showBox = screen.getByLabelText("Show volume box");
        const showAxes = screen.getByLabelText("Show axes");

        expect(showBox).toBeChecked();
        expect(showAxes).toBeChecked();

        fireEvent.click(showBox);
        fireEvent.click(showAxes);

        expect(showBox).not.toBeChecked();
        expect(showAxes).not.toBeChecked();
    });

    it("toggles sync 3D click to slices", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        expect(
            await screen.findByText(/3D map · drag orbit · wheel zoom/i),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole("tab", { name: "Appearance" }));

        const syncPick = screen.getByLabelText("Sync 3D click to slices");

        expect(syncPick).toBeChecked();

        fireEvent.click(syncPick);
        expect(syncPick).not.toBeChecked();

        fireEvent.click(syncPick);
        expect(syncPick).toBeChecked();
    });

    it("changes the 3D color mode", async () => {
        renderViewer();

        expect(await screen.findByText("Total 3")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "3D Map" }));
        fireEvent.click(screen.getByRole("tab", { name: "Appearance" }));

        const colorModeSelect = screen
            .getAllByRole("combobox")
            .find((el) => el.textContent?.trim() === "Class");

        expect(colorModeSelect).toBeDefined();

        fireEvent.mouseDown(colorModeSelect!);
        fireEvent.click(await screen.findByText("Score"));

        expect(screen.getAllByText("Score").length).toBeGreaterThan(0);
    });
});
