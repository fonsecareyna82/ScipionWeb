import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildAngularSpikes } from "../../analyze/mesh-volume-view";

describe("buildAngularSpikes", () => {
    const distribution = { directions: [[0, 0, 1], [1, 0, 0]], counts: [10, 5], maxCount: 10 };

    it("puts one spike per direction on the sphere around the box, as long as its count", () => {
        const spikes = buildAngularSpikes(distribution, new THREE.Vector3(1, 0, 0), 2, 0.5);
        expect(spikes.count).toBe(2);

        const matrix = new THREE.Matrix4();
        const position = new THREE.Vector3();
        const rotation = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        spikes.getMatrixAt(0, matrix);
        matrix.decompose(position, rotation, scale);
        expect(position.toArray()).toEqual([1, 0, 2].map((value) => expect.closeTo(value, 5)));
        expect(scale.y).toBeCloseTo(1, 5); // the most seen direction: half the radius of 2
        expect(new THREE.Vector3(0, 1, 0).applyQuaternion(rotation).z).toBeCloseTo(1, 5);

        spikes.getMatrixAt(1, matrix);
        matrix.decompose(position, rotation, scale);
        expect(position.x).toBeCloseTo(3, 5);
        expect(scale.y).toBeCloseTo(0.5, 5); // half the particles, half the length
    });

    it("colors the most seen direction warmer than the rarest", () => {
        const spikes = buildAngularSpikes(distribution, new THREE.Vector3(), 1, 0.4);
        const most = new THREE.Color();
        const fewer = new THREE.Color();
        spikes.getColorAt(0, most);
        spikes.getColorAt(1, fewer);
        expect(most.getHex()).not.toBe(fewer.getHex());
        expect(most.r).toBeGreaterThan(most.b * 5); // the red end of the colormap
    });
});
