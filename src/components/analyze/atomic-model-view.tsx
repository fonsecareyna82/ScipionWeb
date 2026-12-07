import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildAtomicModelObject, type MeshAtomicModel, type MeshAtomicStyle } from "./atomic-model-render";

/** An atomic model on its own (atoms in Å), framed on its centre: drag to turn, wheel to zoom, right drag to pan. */
export type AtomicModelAlone = MeshAtomicModel & { center: number[]; radius: number };

const BACKGROUND = 0xe8ecf1;
const CAMERA_FOV = 35;

export default function AtomicModelView({
    model,
    style,
    resetViewKey = 0,
    onError,
}: {
    model: AtomicModelAlone;
    style: MeshAtomicStyle;
    resetViewKey?: number;
    onError?: (message: string) => void;
}) {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const sceneRef = useRef<{
        scene: THREE.Scene;
        group: THREE.Group;
        render: () => void;
        reset: () => void;
    } | null>(null);
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        let renderer: THREE.WebGLRenderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        } catch (error: any) {
            onErrorRef.current?.(error?.message || "3D graphics are not available in this browser");
            return;
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.display = "block";
        host.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(BACKGROUND);
        const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.01, 100);
        scene.add(camera);
        scene.add(new THREE.AmbientLight(0xffffff, 0.55));
        const key = new THREE.DirectionalLight(0xffffff, 0.9);
        key.position.set(1, 1.2, 2);
        camera.add(key);
        const fill = new THREE.DirectionalLight(0xffffff, 0.35);
        fill.position.set(-1.5, -0.5, 1);
        camera.add(fill);

        const group = new THREE.Group();
        scene.add(group);

        const controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.1;

        let frame = 0;
        const render = () => {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (controls.update()) render();
                renderer.render(scene, camera);
            });
        };
        const reset = () => {
            // The model fills the view: its radius is 1 in the frame it is drawn in
            const distance = 1.15 / Math.sin((CAMERA_FOV * Math.PI) / 360);
            camera.position.set(0, 0, distance);
            camera.up.set(0, 1, 0);
            controls.target.set(0, 0, 0);
            controls.update();
            render();
        };
        const resize = () => {
            const width = Math.max(1, host.clientWidth);
            const height = Math.max(1, host.clientHeight);
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            render();
        };
        controls.addEventListener("change", render);
        const observer = new ResizeObserver(resize);
        observer.observe(host);
        resize();
        reset();
        sceneRef.current = { scene, group, render, reset };

        return () => {
            observer.disconnect();
            controls.dispose();
            if (frame) cancelAnimationFrame(frame);
            disposeChildren(group);
            renderer.dispose();
            renderer.forceContextLoss();
            if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
            sceneRef.current = null;
        };
    }, []);

    useEffect(() => {
        const current = sceneRef.current;
        if (!current) return;
        disposeChildren(current.group);
        const center = model.center ?? [0, 0, 0];
        const frame = {
            ratio: [1, 1, 1] as [number, number, number],
            // Positions are in Å: (position + 0.5) - 0.5 - centre, over the radius
            center: [Number(center[0]), Number(center[1]), Number(center[2])] as [number, number, number],
            scale: Math.max(1e-6, Number(model.radius) || 1),
        };
        current.group.add(buildAtomicModelObject(model, frame, style));
        current.render();
    }, [model, style.representation, style.colorBy]);

    useEffect(() => {
        if (resetViewKey) sceneRef.current?.reset();
    }, [resetViewKey]);

    return <div ref={hostRef} data-testid="atomic-model-view" style={{ width: "100%", height: "100%" }} />;
}

function disposeChildren(group: THREE.Group) {
    for (const child of [...group.children]) {
        group.remove(child);
        child.traverse((object) => {
            const mesh = object as THREE.Mesh;
            mesh.geometry?.dispose();
            const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
            if (Array.isArray(material)) material.forEach((item) => item.dispose());
            else material?.dispose();
        });
    }
}
