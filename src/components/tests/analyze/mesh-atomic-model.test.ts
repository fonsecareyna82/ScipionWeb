import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { atomicBFactorRange, buildAtomicModelObject, meshVoxelFrame } from "../../analyze/atomic-model-render";

describe("atomic model in the 3D view", () => {
    // Three atoms of one chain and one of another, in voxels of a 100 voxel map shown as a 50 voxel mesh
    const model = {
        positions: [10, 10, 10, 13.8, 10, 10, 13.8, 13.8, 10, 60, 60, 60],
        elements: ["C", "N", "O", "S"],
        chainIndex: [0, 0, 0, 1],
        bonds: [0, 1, 1, 2],
        backbone: [0, 1],
        samplingRate: 1,
    };
    const mesh = { dims: [50, 50, 50], sourceDims: [100, 100, 100], center: [24.5, 24.5, 24.5], scale: 25 } as any;

    it("goes from the map's voxels to the frame of a reduced surface", () => {
        expect(meshVoxelFrame(mesh)).toEqual({ ratio: [0.5, 0.5, 0.5], center: [24.5, 24.5, 24.5], scale: 25 });
        expect(meshVoxelFrame({ ...mesh, center: undefined })).toBeNull();
    });

    it("draws half a cylinder per atom of each link, from the atom, in its color", () => {
        const frame = meshVoxelFrame(mesh)!;
        const group = buildAtomicModelObject(model, frame, { representation: "sticks", colorBy: "element" });
        const [links, joints] = group.children as THREE.InstancedMesh[];
        expect(links.count).toBe(4);
        expect(joints.count).toBe(3);

        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        links.getMatrixAt(0, matrix);
        position.setFromMatrixPosition(matrix);
        // voxel 10 of the map: (10.5 * 0.5 - 0.5 - 24.5) / 25
        expect(position.x).toBeCloseTo((10.5 * 0.5 - 0.5 - 24.5) / 25, 6);
        const color = new THREE.Color();
        links.getColorAt(1, color);
        expect(color.getHex()).toBe(0x3050f8); // nitrogen
    });

    it("draws only the backbone when asked, in the color of the chain", () => {
        const group = buildAtomicModelObject(model, meshVoxelFrame(mesh)!, { representation: "backbone", colorBy: "chain" });
        const [links] = group.children as THREE.InstancedMesh[];
        expect(links.count).toBe(2);
        const first = new THREE.Color();
        const second = new THREE.Color();
        links.getColorAt(0, first);
        links.getColorAt(1, second);
        expect(first.getHex()).toBe(second.getHex());
    });

    it("colors by B-factor from the lowest (blue) to the highest (red)", () => {
        const withB = { ...model, bFactors: [10, 20, 90, 50] };
        // The 2nd and 98th percentiles of 10, 20, 50, 90
        const range = atomicBFactorRange(withB)!;
        expect(range[0]).toBeCloseTo(10.6, 5);
        expect(range[1]).toBeCloseTo(87.6, 5);
        expect(atomicBFactorRange({ bFactors: [] })).toBeNull();

        const group = buildAtomicModelObject(withB, meshVoxelFrame(mesh)!, { representation: "sticks", colorBy: "bfactor" });
        const [links] = group.children as THREE.InstancedMesh[];
        const low = new THREE.Color();
        const high = new THREE.Color();
        links.getColorAt(0, low); // atom 0, B 10
        links.getColorAt(3, high); // atom 2, B 90
        expect(low.b).toBeGreaterThan(low.r);
        expect(high.r).toBeGreaterThan(high.b);
    });

    it("draws nothing without links", () => {
        const group = buildAtomicModelObject({ ...model, backbone: [] }, meshVoxelFrame(mesh)!, {
            representation: "backbone",
            colorBy: "chain",
        });
        expect(group.children).toHaveLength(0);
    });
});
