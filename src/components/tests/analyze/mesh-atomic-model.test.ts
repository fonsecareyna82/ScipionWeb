import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
    IDENTITY_ATOMIC_MOVE,
    atomicModelCentre,
    atomicMoveFrameMatrix,
    atomicBFactorRange,
    composeAtomicMoves,
    movedAtomPositions,
    buildAtomicModelObject,
    frameShiftToVoxels,
    isIdentityAtomicMove,
    meshVoxelFrame,
    shiftAtomicMove,
    turnAtomicMove,
    voxelFrameMatrix,
} from "../../analyze/atomic-model-render";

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

    it("turns a model about its centre and shifts it, in the map's voxels", () => {
        const centre = atomicModelCentre({ positions: [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0] });
        expect(centre.toArray()).toEqual([1, 1, 0]);
        const quarter = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
        const turned = turnAtomicMove(IDENTITY_ATOMIC_MOVE, quarter, centre);
        // (x, y) -> (-y, x) about (1, 1): the centre stays, the corner (0, 0) goes to (2, 0)
        expect(turned.rotation.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([0, -1, 0, 1, 0, 0, 0, 0, 1]);
        expect(turned.translation.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([2, 0, 0]);
        const shifted = shiftAtomicMove(turned, new THREE.Vector3(1, 2, 3));
        expect(shifted.translation.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([3, 2, 3]);
        expect(isIdentityAtomicMove(IDENTITY_ATOMIC_MOVE)).toBe(true);
        expect(isIdentityAtomicMove(shifted)).toBe(false);
        // A turn after the shift is about the moved centre
        const again = turnAtomicMove(shifted, quarter, centre);
        const movedCentre = new THREE.Vector3(1, 1, 0);
        const apply = (m: typeof again, p: THREE.Vector3) => new THREE.Vector3(
            m.rotation[0] * p.x + m.rotation[1] * p.y + m.rotation[2] * p.z + m.translation[0],
            m.rotation[3] * p.x + m.rotation[4] * p.y + m.rotation[5] * p.z + m.translation[1],
            m.rotation[6] * p.x + m.rotation[7] * p.y + m.rotation[8] * p.z + m.translation[2],
        );
        expect(apply(again, movedCentre).distanceTo(apply(shifted, movedCentre))).toBeLessThan(1e-9);
    });

    it("draws the moved atoms where the move puts them, in the frame of the surface", () => {
        const frame = meshVoxelFrame(mesh)!;
        const move = shiftAtomicMove(IDENTITY_ATOMIC_MOVE, new THREE.Vector3(10, 0, 0));
        const atom = new THREE.Vector3(10, 10, 10);
        const drawn = atom.clone().applyMatrix4(voxelFrameMatrix(frame)).applyMatrix4(atomicMoveFrameMatrix(move, frame));
        const expected = new THREE.Vector3(20, 10, 10).applyMatrix4(voxelFrameMatrix(frame));
        expect(drawn.distanceTo(expected)).toBeLessThan(1e-9);
        // A shift on screen in the frame of the surface comes back in voxels
        const back = frameShiftToVoxels(new THREE.Vector3(10, 0, 0).applyMatrix4(new THREE.Matrix4().makeScale(0.5 / 25, 0.5 / 25, 0.5 / 25)), frame);
        expect(back.x).toBeCloseTo(10);
    });

    it("moves each chain by its own move and draws only the links asked for", () => {
        const twoChains = { ...model, chainIndex: [0, 0, 0, 1] };
        const shiftB = shiftAtomicMove(IDENTITY_ATOMIC_MOVE, new THREE.Vector3(0, 0, 5));
        const moved = movedAtomPositions(twoChains, [IDENTITY_ATOMIC_MOVE, shiftB]);
        expect(Array.from(moved)).toEqual([10, 10, 10, 13.8, 10, 10, 13.8, 13.8, 10, 60, 60, 65].map(Math.fround));
        expect(movedAtomPositions(twoChains, [])).toBe(twoChains.positions);
        expect(atomicModelCentre({ positions: moved, chainIndex: twoChains.chainIndex }, 1).toArray()).toEqual([60, 60, 65]);

        const turn = turnAtomicMove(IDENTITY_ATOMIC_MOVE, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2), new THREE.Vector3());
        const both = composeAtomicMoves(shiftB, turn);
        expect(both.translation.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([0, 0, 5]);
        expect(both.rotation.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([0, -1, 0, 1, 0, 0, 0, 0, 1]);

        const frame = meshVoxelFrame(mesh)!;
        const style = { representation: "sticks" as const, colorBy: "chain" as const };
        const all = buildAtomicModelObject(twoChains, frame, style);
        const first = buildAtomicModelObject(twoChains, frame, style, [], (a, b) => a === 0 && b === 1);
        expect((all.children[0] as THREE.InstancedMesh).count).toBe(4);
        expect((first.children[0] as THREE.InstancedMesh).count).toBe(2);
        expect(buildAtomicModelObject(twoChains, frame, style, [], () => false).children).toHaveLength(0);
    });
});
