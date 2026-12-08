import * as THREE from "three";
import type { VolumeSurfaceMesh } from "@/services/ProjectService";
import { MAX_DRAWN_BONDS } from "./volume-3d-types";
import { colormapStops, sampleColormap } from "./mesh-render-style";

/** An atomic model in the voxels (x, y, z) of the map; bonds and backbone are pairs of atom indices. */
export type MeshAtomicModel = {
    positions: ArrayLike<number>;
    elements: string[];
    chainIndex: ArrayLike<number>;
    bonds: ArrayLike<number>;
    backbone: ArrayLike<number>;
    samplingRate: number;
    // How much each atom moves (Å²), as written in the file
    bFactors?: ArrayLike<number>;
};

export type MeshAtomicStyle = {
    representation: "backbone" | "sticks";
    colorBy: "chain" | "element" | "bfactor";
};

// Low B-factors (well ordered) in blue, high ones (flexible) in red
export const BFACTOR_COLORMAP = "turbo";


const ELEMENT_COLORS: Record<string, number> = {
    C: 0x909090, N: 0x3050f8, O: 0xff0d0d, S: 0xffff30, P: 0xff8000, H: 0xffffff, SE: 0xffa100,
    FE: 0xe06633, ZN: 0x7d80b0, MG: 0x8aff00, CA: 0x3dff00, NA: 0xab5cf2, CL: 0x1ff01f, K: 0x8f40d4,
};
const OTHER_ELEMENT_COLOR = 0xff1493;
const CHAIN_COLORS = [
    0x4e79a7, 0xf28e2b, 0x59a14f, 0xe15759, 0xb07aa1, 0x76b7b2, 0xedc948, 0xff9da7, 0x9c755f, 0x8cd17d,
    0xd37295, 0x499894,
];

/** From the map's voxels to the frame of the surface (the mesh may be a reduction of the map). */
export type MeshVoxelFrame = { ratio: [number, number, number]; center: [number, number, number]; scale: number };

export function meshVoxelFrame(mesh: VolumeSurfaceMesh): MeshVoxelFrame | null {
    const center = mesh.center;
    const scale = Number(mesh.scale);
    if (!center || center.length < 3 || !Number.isFinite(scale) || scale <= 0) return null;
    const dims = mesh.dims;
    const source = mesh.sourceDims ?? mesh.dims;
    // dims are (z, y, x)
    const ratio: [number, number, number] = [
        source?.[2] ? dims[2] / source[2] : 1,
        source?.[1] ? dims[1] / source[1] : 1,
        source?.[0] ? dims[0] / source[0] : 1,
    ];
    return { ratio, center: [Number(center[0]), Number(center[1]), Number(center[2])], scale };
}

/** A rigid move of the atoms by hand, in the map's voxels: v' = R v + t (R row by row). */
export type AtomicMove = { rotation: number[]; translation: [number, number, number] };

export const IDENTITY_ATOMIC_MOVE: AtomicMove = { rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1], translation: [0, 0, 0] };

export function isIdentityAtomicMove(move: AtomicMove | null | undefined): boolean {
    if (!move) return true;
    return move.rotation.every((value, index) => Math.abs(value - IDENTITY_ATOMIC_MOVE.rotation[index]) < 1e-9)
        && move.translation.every((value) => Math.abs(value) < 1e-9);
}

function moveMatrix(move: AtomicMove): THREE.Matrix4 {
    const r = move.rotation;
    const t = move.translation;
    return new THREE.Matrix4().set(
        r[0], r[1], r[2], t[0],
        r[3], r[4], r[5], t[1],
        r[6], r[7], r[8], t[2],
        0, 0, 0, 1,
    );
}

function moveFromMatrix(matrix: THREE.Matrix4): AtomicMove {
    const e = matrix.elements; // column major
    return {
        rotation: [e[0], e[4], e[8], e[1], e[5], e[9], e[2], e[6], e[10]],
        translation: [e[12], e[13], e[14]],
    };
}

/** From the map's voxels to the frame of the surface, as a matrix. */
export function voxelFrameMatrix(frame: MeshVoxelFrame): THREE.Matrix4 {
    const [rx, ry, rz] = frame.ratio;
    const s = frame.scale;
    return new THREE.Matrix4().set(
        rx / s, 0, 0, (0.5 * rx - 0.5 - frame.center[0]) / s,
        0, ry / s, 0, (0.5 * ry - 0.5 - frame.center[1]) / s,
        0, 0, rz / s, (0.5 * rz - 0.5 - frame.center[2]) / s,
        0, 0, 0, 1,
    );
}

/** The matrix that draws the moved atoms in the frame of the surface. */
export function atomicMoveFrameMatrix(move: AtomicMove, frame: MeshVoxelFrame): THREE.Matrix4 {
    const toFrame = voxelFrameMatrix(frame);
    return toFrame.clone().multiply(moveMatrix(move)).multiply(toFrame.clone().invert());
}

/** The centre of the atoms (voxels), where the model turns about; only those of one chain when given. */
export function atomicModelCentre(
    model: Pick<MeshAtomicModel, "positions"> & Partial<Pick<MeshAtomicModel, "chainIndex">>,
    chain: number | null = null,
): THREE.Vector3 {
    const centre = new THREE.Vector3();
    const total = Math.floor(model.positions.length / 3);
    let count = 0;
    for (let atom = 0; atom < total; atom++) {
        if (chain != null && Number(model.chainIndex?.[atom]) !== chain) continue;
        centre.x += Number(model.positions[atom * 3]);
        centre.y += Number(model.positions[atom * 3 + 1]);
        centre.z += Number(model.positions[atom * 3 + 2]);
        count++;
    }
    return count > 0 ? centre.divideScalar(count) : centre;
}

/** One move after the other (first, then after), as a single move. */
export function composeAtomicMoves(after: AtomicMove, first: AtomicMove): AtomicMove {
    return cleanRotation(moveFromMatrix(moveMatrix(after).multiply(moveMatrix(first))));
}

/** The move of each chain (by chain index); chains without one stay where they are. */
export type AtomicChainMoves = AtomicMove[];

export function chainMoveOf(moves: AtomicChainMoves | null | undefined, chain: number): AtomicMove {
    return moves?.[chain] ?? IDENTITY_ATOMIC_MOVE;
}

/** The positions (voxels) of the atoms, each moved by the move of its chain. */
export function movedAtomPositions(
    model: Pick<MeshAtomicModel, "positions" | "chainIndex">,
    moves: AtomicChainMoves | null | undefined,
): ArrayLike<number> {
    if (!moves || moves.every((move) => isIdentityAtomicMove(move))) return model.positions;
    const total = Math.floor(model.positions.length / 3);
    const result = new Float32Array(total * 3);
    for (let atom = 0; atom < total; atom++) {
        const { rotation: r, translation: t } = chainMoveOf(moves, Number(model.chainIndex[atom]) || 0);
        const x = Number(model.positions[atom * 3]);
        const y = Number(model.positions[atom * 3 + 1]);
        const z = Number(model.positions[atom * 3 + 2]);
        result[atom * 3] = r[0] * x + r[1] * y + r[2] * z + t[0];
        result[atom * 3 + 1] = r[3] * x + r[4] * y + r[5] * z + t[1];
        result[atom * 3 + 2] = r[6] * x + r[7] * y + r[8] * z + t[2];
    }
    return result;
}

/** The move followed by a turn (given in the axes of the map) about the moved centre of the atoms. */
export function turnAtomicMove(move: AtomicMove, turn: THREE.Quaternion, centre: THREE.Vector3): AtomicMove {
    const moved = centre.clone().applyMatrix4(moveMatrix(move));
    const about = new THREE.Matrix4().makeTranslation(moved.x, moved.y, moved.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(turn))
        .multiply(new THREE.Matrix4().makeTranslation(-moved.x, -moved.y, -moved.z));
    return cleanRotation(moveFromMatrix(about.multiply(moveMatrix(move))));
}

/** The move followed by a shift in voxels. */
export function shiftAtomicMove(move: AtomicMove, shift: THREE.Vector3): AtomicMove {
    return {
        rotation: [...move.rotation],
        translation: [move.translation[0] + shift.x, move.translation[1] + shift.y, move.translation[2] + shift.z],
    };
}

/** Keeps the rotation exactly a rotation after many small turns (rounding would slowly scale the model). */
function cleanRotation(move: AtomicMove): AtomicMove {
    const quaternion = new THREE.Quaternion().setFromRotationMatrix(moveMatrix(move)).normalize();
    const rotation = moveFromMatrix(new THREE.Matrix4().makeRotationFromQuaternion(quaternion)).rotation;
    return { rotation, translation: move.translation };
}

/** A shift in the frame of the surface as the same shift in the map's voxels. */
export function frameShiftToVoxels(shift: THREE.Vector3, frame: MeshVoxelFrame): THREE.Vector3 {
    return new THREE.Vector3(
        (shift.x * frame.scale) / frame.ratio[0],
        (shift.y * frame.scale) / frame.ratio[1],
        (shift.z * frame.scale) / frame.ratio[2],
    );
}

/** The B-factors of the ends of the colors: the 2nd and 98th percentiles, so a few extreme atoms (loose ends,
 * waters) do not leave all the others in one color. Null when the model has none. */
export function atomicBFactorRange(model: Pick<MeshAtomicModel, "bFactors">): [number, number] | null {
    const values = model.bFactors;
    if (!values || values.length === 0) return null;
    const finite: number[] = [];
    for (let index = 0; index < values.length; index++) {
        const value = Number(values[index]);
        if (Number.isFinite(value)) finite.push(value);
    }
    if (finite.length === 0) return null;
    finite.sort((a, b) => a - b);
    const percentile = (fraction: number) => {
        const position = fraction * (finite.length - 1);
        const lower = Math.floor(position);
        const upper = Math.min(finite.length - 1, lower + 1);
        return finite[lower] + (finite[upper] - finite[lower]) * (position - lower);
    };
    return [percentile(0.02), percentile(0.98)];
}

// Paints an atom's color into target
function atomColorizer(model: MeshAtomicModel, colorBy: MeshAtomicStyle["colorBy"]) {
    if (colorBy === "bfactor") {
        const range = atomicBFactorRange(model);
        const stops = colormapStops(BFACTOR_COLORMAP);
        const scratch = new THREE.Color();
        return (index: number, target: THREE.Color) => {
            const value = Number(model.bFactors?.[index]);
            if (!range || !Number.isFinite(value)) return target.setHex(OTHER_ELEMENT_COLOR);
            // All alike: the middle color
            const fraction = range[1] > range[0] ? Math.max(0, Math.min(1, (value - range[0]) / (range[1] - range[0]))) : 0.5;
            return sampleColormap(stops, fraction, target, scratch);
        };
    }
    if (colorBy === "element") {
        return (index: number, target: THREE.Color) =>
            target.setHex(ELEMENT_COLORS[(model.elements[index] || "").toUpperCase()] ?? OTHER_ELEMENT_COLOR);
    }
    return (index: number, target: THREE.Color) =>
        target.setHex(CHAIN_COLORS[Math.abs(Number(model.chainIndex[index]) || 0) % CHAIN_COLORS.length]);
}

// One cylinder per half link, each half in the color of its atom, in the frame of the surface
export function buildAtomicModelObject(
    model: MeshAtomicModel,
    frame: MeshVoxelFrame,
    style: MeshAtomicStyle,
    clippingPlanes: THREE.Plane[] = [],
    // Only the links (pairs of atoms) it keeps are drawn
    linkFilter?: (first: number, second: number) => boolean,
): THREE.Group {
    const group = new THREE.Group();
    group.name = "atomic-model";
    const sticks = style.representation === "sticks" && model.bonds.length / 2 <= MAX_DRAWN_BONDS;
    const allLinks = sticks ? model.bonds : model.backbone;
    let links: ArrayLike<number> = allLinks;
    if (linkFilter) {
        const kept: number[] = [];
        for (let index = 0; index + 1 < allLinks.length; index += 2) {
            const first = Number(allLinks[index]);
            const second = Number(allLinks[index + 1]);
            if (linkFilter(first, second)) kept.push(first, second);
        }
        links = kept;
    }
    const linkCount = Math.floor(links.length / 2);
    if (linkCount === 0) return group;

    const toFrame = (atom: number, target: THREE.Vector3) => {
        const base = atom * 3;
        return target.set(
            ((Number(model.positions[base]) + 0.5) * frame.ratio[0] - 0.5 - frame.center[0]) / frame.scale,
            ((Number(model.positions[base + 1]) + 0.5) * frame.ratio[1] - 0.5 - frame.center[1]) / frame.scale,
            ((Number(model.positions[base + 2]) + 0.5) * frame.ratio[2] - 0.5 - frame.center[2]) / frame.scale,
        );
    };
    // Radius in Å, then in the frame of the surface
    const radiusAngstrom = sticks ? 0.2 : 0.45;
    const radius = (radiusAngstrom / Math.max(1e-6, model.samplingRate)) * frame.ratio[0] / frame.scale;

    const geometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1);
    geometry.translate(0, 0.5, 0);
    const material = new THREE.MeshPhongMaterial({ color: 0xffffff, clippingPlanes });
    const mesh = new THREE.InstancedMesh(geometry, material, linkCount * 2);
    const up = new THREE.Vector3(0, 1, 0);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const middle = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const paint = atomColorizer(model, style.colorBy);
    let instance = 0;
    for (let link = 0; link < linkCount; link++) {
        const first = Number(links[link * 2]);
        const second = Number(links[link * 2 + 1]);
        toFrame(first, a);
        toFrame(second, b);
        middle.addVectors(a, b).multiplyScalar(0.5);
        for (const [atom, start] of [[first, a], [second, b]] as const) {
            direction.subVectors(middle, start);
            const length = direction.length();
            if (length > 0) direction.divideScalar(length);
            else direction.copy(up);
            rotation.setFromUnitVectors(up, direction);
            scale.set(radius, length, radius);
            matrix.compose(start, rotation, scale);
            mesh.setMatrixAt(instance, matrix);
            mesh.setColorAt(instance, paint(atom, color));
            instance++;
        }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    group.add(mesh);

    // Round joints, so the sticks and the trace look continuous
    const joints = new Set<number>();
    for (let index = 0; index < linkCount * 2; index++) joints.add(Number(links[index]));
    const sphere = new THREE.SphereGeometry(1, 10, 8);
    const jointMesh = new THREE.InstancedMesh(sphere, material.clone(), joints.size);
    let joint = 0;
    for (const atom of joints) {
        toFrame(atom, a);
        matrix.makeScale(radius, radius, radius).setPosition(a);
        jointMesh.setMatrixAt(joint, matrix);
        jointMesh.setColorAt(joint, paint(atom, color));
        joint++;
    }
    jointMesh.instanceMatrix.needsUpdate = true;
    if (jointMesh.instanceColor) jointMesh.instanceColor.needsUpdate = true;
    group.add(jointMesh);
    return group;
}
