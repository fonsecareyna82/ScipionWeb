import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import type {
  VolumeColorMode,
  VolumeRegionLabels,
} from "./volume-color-utils";
import {
  normalizeVolumeClipBounds,
  type VolumeCameraCommand,
  type VolumeClipBounds,
  type VolumeSliceVisibility,
} from "./volume-3d-types";
import {
  createVolumeOrientationGizmo,
  type VolumeOrientationGizmo,
} from "./volume-orientation-gizmo";
import { backgroundBehind, canvasToPng, exportScale, type VolumeImageCapture } from "./volume-image-export";

export type GpuVolumeViewProps = {
  values: number[] | Float32Array;
  dims: { x: number; y: number; z: number };
  order?: "zyx" | "xyz";
  spacing?: [number, number, number];
  rangeMin: number;
  rangeMax: number;
  isoMin: number;
  isoMax: number;
  opacity: number;
  colormap: string;
  colorMode?: VolumeColorMode;
  regions?: VolumeRegionLabels | null;
  shell?: number;
  renderMode?: "volume" | "surface";
  // How volume mode draws a ray: blend the densities (dvr), keep the
  // brightest one (mip), or stop at the lower threshold as a lit surface (iso).
  rayMode?: VolumeRayMode;
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  resetViewKey?: number;
  cameraCommand?: VolumeCameraCommand | null;
  clipBounds?: VolumeClipBounds;
  sliceVisibility?: VolumeSliceVisibility;
  slicePlaneOpacity?: number;
  onError?: (msg: string) => void;
  /** The browser took the graphics context away (too many 3D views, or the graphics card reset): rebuild the view. */
  onContextLost?: () => void;
  // Set by the view: saves the current view as a PNG.
  captureRef?: React.MutableRefObject<VolumeImageCapture | null>;
};



export type VolumeRayMode = "dvr" | "mip" | "iso";

function rayModeToId(rayMode: VolumeRayMode) {
  if (rayMode === "mip") return 1;
  if (rayMode === "iso") return 2;
  return 0;
}

// The key light comes from the upper left of the camera, as on the surfaces.
const CAMERA_KEY_LIGHT = new THREE.Vector3(-1.2, 1.4, 2.0).normalize();

// A frame that arrives this late after it was asked for is a slow one; after a
// few in a row the pixel density goes down a step (never below the minimum).
const SLOW_FRAME_MS = 150;
const SLOW_FRAMES_BEFORE_DOWNSCALE = 3;
const MIN_PIXEL_RATIO = 0.5;

const VERT = `
  varying vec3 vPos;
  varying vec3 vCamLocal;

  uniform mat4 uInvModel;

  void main() {
    vPos = position;
    vCamLocal = (uInvModel * vec4(cameraPosition, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = `
  precision highp float;
  precision highp sampler3D;

  varying vec3 vPos;
  varying vec3 vCamLocal;

  uniform sampler3D uTex;
  uniform sampler3D uRegionTex;
  uniform int uHasRegions;
  uniform int uColorMode;
  uniform vec3 uTexSize;

  uniform float uDataMin;
  uniform float uDataMax;

  uniform float uIsoMin;
  uniform float uIsoMax;
  uniform float uOpacity;
  uniform float uShell;
  uniform int uIsoMode;
  uniform int uRayMode;
  uniform int uSteps;
  uniform int uCmap;
  uniform vec3 uLightDir;
  uniform vec3 uClipMin;
  uniform vec3 uClipMax;
  uniform vec3 uSliceVisible;
  uniform float uSliceOpacity;

  float sampleD(vec3 uvw) {
  float raw = texture(uTex, uvw).r;
  float span = max(abs(uDataMax - uDataMin), 1e-12);

  return clamp(
    (raw - uDataMin) / span,
    0.0,
    1.0
  );
  }

  vec3 palette5(float t, vec3 c0, vec3 c1, vec3 c2, vec3 c3, vec3 c4) {
    float x = clamp(t, 0.0, 1.0) * 4.0;
    if (x < 1.0) return mix(c0, c1, x);
    if (x < 2.0) return mix(c1, c2, x - 1.0);
    if (x < 3.0) return mix(c2, c3, x - 2.0);
    return mix(c3, c4, x - 3.0);
  }

  vec3 viridis(float t) {
    return palette5(
      t,
      vec3(0.267, 0.005, 0.329),
      vec3(0.283, 0.141, 0.458),
      vec3(0.254, 0.265, 0.530),
      vec3(0.207, 0.372, 0.553),
      vec3(0.993, 0.906, 0.144)
    );
  }

  vec3 magma(float t) {
    return palette5(
      t,
      vec3(0.001, 0.000, 0.014),
      vec3(0.213, 0.066, 0.333),
      vec3(0.549, 0.118, 0.360),
      vec3(0.855, 0.180, 0.110),
      vec3(0.987, 0.991, 0.749)
    );
  }

  vec3 inferno(float t) {
    return palette5(
      t,
      vec3(0.002, 0.000, 0.014),
      vec3(0.273, 0.074, 0.458),
      vec3(0.578, 0.148, 0.404),
      vec3(0.865, 0.317, 0.118),
      vec3(0.988, 0.998, 0.645)
    );
  }

  vec3 plasma(float t) {
    return palette5(
      t,
      vec3(0.050, 0.030, 0.527),
      vec3(0.386, 0.114, 0.769),
      vec3(0.667, 0.213, 0.559),
      vec3(0.902, 0.411, 0.272),
      vec3(0.940, 0.975, 0.131)
    );
  }

  vec3 cividis(float t) {
    return palette5(
      t,
      vec3(0.000, 0.135, 0.304),
      vec3(0.235, 0.294, 0.433),
      vec3(0.489, 0.458, 0.410),
      vec3(0.741, 0.638, 0.248),
      vec3(0.995, 0.909, 0.217)
    );
  }

  vec3 turbo(float x) {
    x = clamp(x, 0.0, 1.0);
    vec4 v = vec4(1.0, x, x*x, x*x*x);
    vec4 kR = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
    vec4 kG = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
    vec4 kB = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
    return clamp(vec3(dot(v, kR), dot(v, kG), dot(v, kB)), 0.0, 1.0);
  }

  vec3 cmap(float t) {
    if (uCmap == 1) return vec3(t);
    if (uCmap == 2) return magma(t);
    if (uCmap == 3) return inferno(t);
    if (uCmap == 4) return plasma(t);
    if (uCmap == 5) return cividis(t);
    if (uCmap == 6) return turbo(t);
    return viridis(t);
  }

    vec3 hsl2rgb(float h, float s, float l) {
    float c = (1.0 - abs(2.0 * l - 1.0)) * s;
    float hp = h * 6.0;
    float x = c * (1.0 - abs(mod(hp, 2.0) - 1.0));

    vec3 rgb;

    if (hp < 1.0) rgb = vec3(c, x, 0.0);
    else if (hp < 2.0) rgb = vec3(x, c, 0.0);
    else if (hp < 3.0) rgb = vec3(0.0, c, x);
    else if (hp < 4.0) rgb = vec3(0.0, x, c);
    else if (hp < 5.0) rgb = vec3(x, 0.0, c);
    else rgb = vec3(c, 0.0, x);

    float m = l - c * 0.5;
    return rgb + vec3(m);
  }

  vec3 regionColor(float regionId) {
    float hue = fract(
      (regionId - 1.0) * 0.61803398875 + 0.03
    );

    return hsl2rgb(hue, 0.78, 0.56);
  }

  bool intersectBox(vec3 ro, vec3 rd, out float t0, out float t1) {
    vec3 boxMin = uClipMin - vec3(0.5);
    vec3 boxMax = uClipMax - vec3(0.5);
    vec3 invRd = 1.0 / rd;

    vec3 tMin = (boxMin - ro) * invRd;
    vec3 tMax = (boxMax - ro) * invRd;
    vec3 t1v = min(tMin, tMax);
    vec3 t2v = max(tMin, tMax);

    t0 = max(max(t1v.x, t1v.y), t1v.z);
    t1 = min(min(t2v.x, t2v.y), t2v.z);
    return t1 >= max(t0, 0.0);
  }

  vec4 sampleClipSlice(vec3 uvw) {
    if (uSliceOpacity <= 0.001) return vec4(0.0);
    vec3 epsilon = 0.75 / max(uTexSize, vec3(1.0));
    vec3 axisColor;
    if (uSliceVisible.x > 0.5 && (abs(uvw.x - uClipMin.x) <= epsilon.x || abs(uvw.x - uClipMax.x) <= epsilon.x)) {
      axisColor = vec3(0.937, 0.267, 0.267);
    } else if (uSliceVisible.y > 0.5 && (abs(uvw.y - uClipMin.y) <= epsilon.y || abs(uvw.y - uClipMax.y) <= epsilon.y)) {
      axisColor = vec3(0.133, 0.773, 0.369);
    } else if (uSliceVisible.z > 0.5 && (abs(uvw.z - uClipMin.z) <= epsilon.z || abs(uvw.z - uClipMax.z) <= epsilon.z)) {
      axisColor = vec3(0.231, 0.510, 0.965);
    } else {
      return vec4(0.0);
    }
    float density = sampleD(clamp(uvw, vec3(0.0), vec3(1.0)));
    return vec4(mix(cmap(density), axisColor, 0.20), clamp(uSliceOpacity * (0.42 + 0.58 * density), 0.0, 0.92));
  }

  void main() {
    vec3 ro = vCamLocal;
    vec3 rd = normalize(vPos - vCamLocal);

    float t0, t1;
    if (!intersectBox(ro, rd, t0, t1)) discard;

    t0 = max(t0, 0.0);
    float rayFraction = clamp((t1 - t0) / 1.7320508, 0.02, 1.0);
    float raySteps = max(24.0, ceil(float(uSteps) * rayFraction));
    float dt = (t1 - t0) / raySteps;
    vec4 acc = vec4(0.0);

    vec3 entryUvw = ro + rd * t0 + vec3(0.5);
    vec4 entrySlice = sampleClipSlice(entryUvw);
    acc.rgb += (1.0 - acc.a) * entrySlice.rgb * entrySlice.a;
    acc.a += (1.0 - acc.a) * entrySlice.a;

    float denom = max(1e-5, (uIsoMax - uIsoMin));
    vec3 texStep = 1.0 / max(uTexSize, vec3(1.0));
    vec3 lightDir = normalize(uLightDir);

    float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float tJit = (jitter - 0.5) * dt;

    if (uIsoMode == 0 && uRayMode == 1) {
      // Maximum intensity projection: the brightest density along the ray.
      float brightest = 0.0;
      for (int i = 0; i < 512; i++) {
        if (float(i) >= raySteps) break;
        vec3 uvw = ro + rd * (t0 + dt * (float(i) + 0.5)) + 0.5;
        brightest = max(brightest, sampleD(uvw));
      }
      float v = clamp((brightest - uIsoMin) / denom, 0.0, 1.0);
      if (v <= 0.002 && acc.a <= 0.001) discard;
      vec3 col = uColorMode == 0 && uCmap != 1 ? cmap(0.72) * (0.25 + 0.75 * v) : cmap(v);
      float a = clamp(v * (0.35 + 0.65 * uOpacity) * 1.6, 0.0, 1.0);
      acc.rgb += (1.0 - acc.a) * col * a;
      acc.a += (1.0 - acc.a) * a;
      gl_FragColor = acc;
      return;
    }

    if (uIsoMode == 0 && uRayMode == 2) {
      // Isosurface: the first point of the ray above the lower threshold,
      // refined between the last two samples, lit like a surface.
      float previousT = t0;
      float previousD = sampleD(ro + rd * t0 + 0.5);
      bool inside = previousD >= uIsoMin;
      float hitT = -1.0;
      if (inside) hitT = t0;
      for (int i = 0; i < 512; i++) {
        if (hitT >= 0.0 || float(i) >= raySteps) break;
        float t = t0 + dt * (float(i) + 1.0);
        float d = sampleD(ro + rd * t + 0.5);
        if (d >= uIsoMin) {
          float lo = previousT;
          float hi = t;
          for (int k = 0; k < 6; k++) {
            float mid = 0.5 * (lo + hi);
            if (sampleD(ro + rd * mid + 0.5) >= uIsoMin) hi = mid; else lo = mid;
          }
          hitT = hi;
        }
        previousT = t;
        previousD = d;
      }
      if (hitT < 0.0) {
        if (acc.a <= 0.001) discard;
        gl_FragColor = acc;
        return;
      }
      vec3 uvw = ro + rd * hitT + 0.5;
      vec3 h = texStep * 1.5;
      vec3 grad = vec3(
        sampleD(uvw + vec3(h.x, 0.0, 0.0)) - sampleD(uvw - vec3(h.x, 0.0, 0.0)),
        sampleD(uvw + vec3(0.0, h.y, 0.0)) - sampleD(uvw - vec3(0.0, h.y, 0.0)),
        sampleD(uvw + vec3(0.0, 0.0, h.z)) - sampleD(uvw - vec3(0.0, 0.0, h.z))
      );
      // The surface faces where the density decreases; a cut through the
      // density (inside at the entry) faces the camera.
      vec3 nrm = inside || length(grad) < 1e-6 ? -rd : normalize(-grad);
      vec3 col;
      if (uColorMode == 2 && uHasRegions == 1) {
        float regionId = floor(texture(uRegionTex, uvw).r * 255.0 + 0.5);
        col = regionId > 0.5 ? regionColor(regionId) : cmap(0.72);
      } else if (uColorMode == 1) {
        col = cmap(clamp((sampleD(uvw + rd * texStep * 2.0) - uIsoMin) / denom, 0.0, 1.0));
      } else {
        col = cmap(0.72);
      }
      vec3 viewDir = -rd;
      if (dot(nrm, viewDir) < 0.0) nrm = -nrm;
      float diff = max(dot(nrm, lightDir), 0.0);
      float fill = max(dot(nrm, normalize(viewDir - lightDir)), 0.0);
      float spec = pow(max(dot(nrm, normalize(lightDir + viewDir)), 0.0), 36.0);
      col = col * (0.18 + 0.72 * diff + 0.18 * fill) + spec * 0.16;
      float a = clamp(uOpacity * 1.6, 0.0, 1.0);
      acc.rgb += (1.0 - acc.a) * col * a;
      acc.a += (1.0 - acc.a) * a;
      gl_FragColor = acc;
      return;
    }

    for (int i = 0; i < 512; i++) {
      if (float(i) >= raySteps) break;

      float tRay = t0 + dt * (float(i) + 0.5) + tJit;
      vec3 p = ro + rd * tRay;
      vec3 uvw = p + 0.5;

      float d = sampleD(uvw);
      float tnorm = clamp((d - uIsoMin) / denom, 0.0, 1.0);

      if (uIsoMode == 0) {
        if (uColorMode == 2 && uHasRegions == 1) {
          float regionId =
            floor(texture(uRegionTex, uvw).r * 255.0 + 0.5);

          if (regionId > 0.5) {
            vec3 col = regionColor(regionId);
            float a = clamp(
              uOpacity * dt * 45.0,
              0.0,
              1.0
            );

            acc.rgb += (1.0 - acc.a) * col * a;
            acc.a += (1.0 - acc.a) * a;

            if (acc.a > 0.94) break;
          }
        } else {
          float density = smoothstep(0.0, 1.0, tnorm);

          if (density > 0.001) {
            vec3 col =
              uColorMode == 0
                ? cmap(0.72)
                : cmap(tnorm);

            vec3 h = texStep * 2.0;

            float dx =
              sampleD(uvw + vec3(h.x, 0.0, 0.0)) -
              sampleD(uvw - vec3(h.x, 0.0, 0.0));

            float dy =
              sampleD(uvw + vec3(0.0, h.y, 0.0)) -
              sampleD(uvw - vec3(0.0, h.y, 0.0));

            float dz =
              sampleD(uvw + vec3(0.0, 0.0, h.z)) -
              sampleD(uvw - vec3(0.0, 0.0, h.z));

            vec3 grad = vec3(dx, dy, dz);
            float gradMag = length(grad);

            // Facing where the density decreases, toward the light that
            // follows the camera.
            vec3 nrm =
              gradMag > 1e-6
                ? -normalize(grad)
                : -rd;

            float ambient = 0.38;
            float diff = max(dot(nrm, lightDir), 0.0);

            vec3 viewDir = normalize(-rd);
            vec3 halfV = normalize(lightDir + viewDir);

            float spec =
              pow(max(dot(nrm, halfV), 0.0), 28.0);

            col =
              col * (ambient + (1.0 - ambient) * diff) +
              spec * 0.10;

            float a =
              pow(density, 1.45) *
              uOpacity *
              dt *
              28.0;

            a = clamp(a, 0.0, 1.0);

            acc.rgb += (1.0 - acc.a) * col * a;
            acc.a += (1.0 - acc.a) * a;

            if (acc.a > 0.94) break;
          }
        }
      } else {
        float isoLevel = uIsoMax;
        float shellFrac = clamp(uShell, 0.02, 1.0);

        float bandClamped = clamp(denom, 0.02, 0.25);
        float shellHalf = 0.5 * bandClamped * shellFrac;

        float distToIso = abs(d - isoLevel);
        float shell = 1.0 - smoothstep(shellHalf, shellHalf * 1.6, distToIso);

        if (shell > 0.0) {
          vec3 h = texStep * 2.0;
          float dx = sampleD(uvw + vec3(h.x, 0.0, 0.0)) - sampleD(uvw - vec3(h.x, 0.0, 0.0));
          float dy = sampleD(uvw + vec3(0.0, h.y, 0.0)) - sampleD(uvw - vec3(0.0, h.y, 0.0));
          float dz = sampleD(uvw + vec3(0.0, 0.0, h.z)) - sampleD(uvw - vec3(0.0, 0.0, h.z));
          vec3 grad = vec3(dx, dy, dz);

          float gradMag = length(grad);
          vec3 nrm = gradMag > 1e-6 ? normalize(grad) : vec3(0.0, 0.0, 1.0);

          float edge = smoothstep(0.002, 0.03, gradMag);

          vec3 col = cmap(tnorm);

          float ambient = 0.35;
          float diff = max(dot(nrm, lightDir), 0.0);
          vec3 viewDir = normalize(-rd);
          vec3 halfV = normalize(lightDir + viewDir);
          float spec = pow(max(dot(nrm, halfV), 0.0), 48.0);

          col = col * (ambient + (1.0 - ambient) * diff) + spec * 0.2;

          float a = shell * edge * uOpacity * dt * 30.0;
          a = clamp(a, 0.0, 1.0);

          acc.rgb += (1.0 - acc.a) * col * a;
          acc.a   += (1.0 - acc.a) * a;

          if (acc.a > 0.85) break;
        }
      }
    }

    vec3 exitUvw = ro + rd * t1 + vec3(0.5);
    // A zero-width clip is a single slice, not two overlapping faces.
    if (distance(entryUvw, exitUvw) > 1e-5) {
      vec4 exitSlice = sampleClipSlice(exitUvw);
      acc.rgb += (1.0 - acc.a) * exitSlice.rgb * exitSlice.a;
      acc.a += (1.0 - acc.a) * exitSlice.a;
    }

    if (acc.a <= 0.001) discard;
    gl_FragColor = acc;
  }
`;

function cmapToId(name: string) {
  const n = (name || "viridis").toLowerCase();
  if (n === "gray" || n === "grey") return 1;
  if (n === "magma") return 2;
  if (n === "inferno") return 3;
  if (n === "plasma") return 4;
  if (n === "cividis") return 5;
  if (n === "turbo") return 6;
  return 0;
}

function colorModeToId(colorMode: VolumeColorMode) {
  if (colorMode === "density") return 1;
  if (colorMode === "components") return 2;
  return 0;
}

function buildFloatTexture(
  values: number[] | Float32Array,
  dims: { x: number; y: number; z: number },
) {
  const { x, y, z } = dims;
  const voxelCount = x * y * z;

  if (values.length !== voxelCount) {
    throw new Error(
      `Invalid 3D volume size: expected ${voxelCount} voxels, received ${values.length}.`,
    );
  }

  const data: Float32Array<ArrayBuffer> =
    values instanceof Float32Array &&
      values.buffer instanceof ArrayBuffer
      ? new Float32Array(
        values.buffer,
        values.byteOffset,
        values.length,
      )
      : new Float32Array(values);

  const tex = new THREE.Data3DTexture(data, x, y, z);

  tex.format = THREE.RedFormat;
  tex.type = THREE.FloatType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;

  return tex;
}

function buildRegionTexture(
  regions: VolumeRegionLabels,
) {
  const { dims, labels } = regions;

  const Tex3D = (THREE as any).Data3DTexture as
    | (new (
      data: Uint8Array,
      width: number,
      height: number,
      depth: number,
    ) => THREE.Data3DTexture)
    | undefined;

  if (!Tex3D) {
    throw new Error(
      "Data3DTexture is not available in this Three.js build.",
    );
  }

  const tex = new Tex3D(
    labels,
    dims.x,
    dims.y,
    dims.z,
  );

  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.wrapR = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;

  (tex as any).internalFormat = "R8";

  return tex;
}

export default function GpuVolumeView({
  values,
  dims,
  spacing,
  rangeMin,
  rangeMax,
  isoMin,
  isoMax,
  opacity,
  colormap,
  colorMode = "solid",
  regions = null,
  shell = 0.12,
  renderMode = "surface",
  rayMode = "dvr",
  autoRotate = false,
  autoRotateSpeed = 0.8,
  resetViewKey = 0,
  cameraCommand = null,
  clipBounds,
  sliceVisibility = { x: false, y: false, z: false },
  slicePlaneOpacity = 0.05,
  onError,
  onContextLost,
  captureRef,
}: GpuVolumeViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  const uInvModelRef = useRef<THREE.Matrix4 | null>(null);
  const orientationGizmoRef = useRef<VolumeOrientationGizmo | null>(null);
  const rafRef = useRef<number | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const requestRenderRef = useRef<() => void>(() => { });
  const resetViewRef = useRef<() => void>(() => { });
  const applyCameraCommandRef = useRef<(command: VolumeCameraCommand) => void>(() => { });

  const onErrorRef = useRef(onError);
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;
  const captureRefRef = useRef(captureRef);
  captureRefRef.current = captureRef;

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  const prevTexRef = useRef<THREE.Data3DTexture | null>(null);

  const prevRegionTexRef =
    useRef<THREE.Data3DTexture | null>(null);

  const [webgl2Ok, setWebgl2Ok] = useState(true);

  const scaleVec = useMemo(() => {
    const sp = spacing ?? [1, 1, 1];
    const dx = dims.x * sp[0];
    const dy = dims.y * sp[1];
    const dz = dims.z * sp[2];
    const m = Math.max(dx, dy, dz) || 1;
    return new THREE.Vector3(dx / m, dy / m, dz / m);
  }, [dims, spacing]);

  const tex = useMemo(() => {
    if (!values?.length) return null;
    return buildFloatTexture(values, dims);
  }, [values, dims]);

  const regionTex = useMemo(() => {
    if (!regions?.labels?.length) return null;

    return buildRegionTexture(regions);
  }, [regions]);

  const colorModeId = useMemo(
    () => colorModeToId(colorMode),
    [colorMode],
  );

  const isoMinNorm = useMemo(() => {
    return rangeMax > rangeMin ? (isoMin - rangeMin) / (rangeMax - rangeMin) : 0.0;
  }, [isoMin, rangeMin, rangeMax]);

  const isoMaxNorm = useMemo(() => {
    return rangeMax > rangeMin ? (isoMax - rangeMin) / (rangeMax - rangeMin) : 1.0;
  }, [isoMax, rangeMin, rangeMax]);

  const cmapId = useMemo(() => cmapToId(colormap), [colormap]);
  const shellClamped = useMemo(() => Math.max(0.02, Math.min(1, shell)), [shell]);
  const normalizedClipBounds = useMemo(() => normalizeVolumeClipBounds(clipBounds), [clipBounds]);

  useEffect(() => {
    if (!tex || !mountRef.current || rendererRef.current) return;

    const mount = mountRef.current;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 50);
    camera.position.set(1.8, 1.2, 1.8);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch (error: any) {
      // The browser would not give the view the graphics card
      sceneRef.current = null;
      cameraRef.current = null;
      onErrorRef.current?.(error?.message || "Error creating WebGL context.");
      return;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    rendererRef.current = renderer;
    mount.appendChild(renderer.domElement);

    const isWebgl2 = (renderer.capabilities as any).isWebGL2;
    setWebgl2Ok(isWebgl2);

    if (!isWebgl2) {
      onErrorRef.current?.("WebGL2 is required for GPU volume rendering.");

      cleanupRef.current = () => {
        if (renderer.domElement.parentElement === mount) {
          mount.removeChild(renderer.domElement);
        }
        renderer.dispose();
        rendererRef.current = null;
        sceneRef.current = null;
        cameraRef.current = null;
      };
      return;
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.rotateSpeed = 0.7;
    controls.panSpeed = 0.9;
    controls.screenSpacePanning = true;
    controls.zoomSpeed = 1.0;
    controls.enableZoom = false;
    controls.enablePan = true;
    // Volume mode rotates the object directly, avoiding the polar-angle
    // clamp imposed by OrbitControls on camera rotation. Surface retains its
    // existing OrbitControls rotation behavior.
    controls.enableRotate = renderMode !== "volume";
    controls.minDistance = 0.12;
    controls.maxDistance = 8.0;

    // setAutoRotateInitialState
    controls.autoRotate = Boolean(autoRotate);
    controls.autoRotateSpeed = Number.isFinite(autoRotateSpeed) ? autoRotateSpeed : 0.8;

    controls.update();
    controlsRef.current = controls;

    const orientationGizmo = createVolumeOrientationGizmo(
      mount,
      normalizedClipBounds,
    );
    orientationGizmoRef.current = orientationGizmo;

    const geometry = new THREE.BoxGeometry(1, 1, 1);

    const uInvModel = new THREE.Matrix4();
    uInvModelRef.current = uInvModel;

    const baseSteps = Math.min(
      512,
      Math.max(
        192,
        Math.ceil(
          Math.max(dims.x, dims.y, dims.z) * 1.35,
        ),
      ),
    );


    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTex: { value: tex },
        uRegionTex: { value: tex },
        uHasRegions: { value: 0 },
        uColorMode: { value: 0 },
        uTexSize: { value: new THREE.Vector3(dims.x, dims.y, dims.z) },
        uDataMin: { value: rangeMin },
        uDataMax: { value: rangeMax },
        uIsoMin: { value: isoMinNorm },
        uIsoMax: { value: isoMaxNorm },
        uOpacity: { value: opacity },
        uShell: { value: shellClamped },
        uIsoMode: { value: renderMode === "volume" ? 0 : 1 },
        uRayMode: { value: rayModeToId(rayMode) },
        uSteps: { value: baseSteps },
        uCmap: { value: cmapId },
        uInvModel: { value: uInvModel },
        uLightDir: { value: new THREE.Vector3(1, 1, 1).normalize() },
        uClipMin: { value: new THREE.Vector3(normalizedClipBounds.x[0], normalizedClipBounds.y[0], normalizedClipBounds.z[0]) },
        uClipMax: { value: new THREE.Vector3(normalizedClipBounds.x[1], normalizedClipBounds.y[1], normalizedClipBounds.z[1]) },
        uSliceVisible: { value: new THREE.Vector3(Number(sliceVisibility.x), Number(sliceVisibility.y), Number(sliceVisibility.z)) },
        uSliceOpacity: { value: clampFloat(slicePlaneOpacity, 0, 1) },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    materialRef.current = material;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.copy(scaleVec);
    meshRef.current = mesh;
    scene.add(mesh);

    const clock = new THREE.Clock();

    const zoomState = {
      targetDistance: 0,
      hasTarget: false,
    };

    const interactionState = {
      isDragging: false,
      lastWheelAt: 0,
      dprApplied: -1,
    };

    // When the GPU cannot keep up (a big volume filling the screen), the frames
    // come late: the pixel density goes one step down and stays there, so the
    // picture never switches back and forth during an interaction.
    const performanceState = {
      scale: 1,
      requestedAt: 0,
      slowFrames: 0,
    };

    const tmpDir = new THREE.Vector3();
    const lightDirLocal = new THREE.Vector3();
    const lightRotation = new THREE.Quaternion();
    const tmpCamDir = new THREE.Vector3();
    const tmpTarget = new THREE.Vector3();


    const baseDpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));

    const setRendererQuality = (force = false) => {
      const now = performance.now();
      const wheelActive =
        now - interactionState.lastWheelAt < 160;

      // Volume raymarching depends on both the pixel grid and the number of
      // samples along each ray. Changing either on pointerdown/pointerup makes
      // the density appear to jump even though the camera has not moved.
      // Keep Volume quality fixed across interaction boundaries; Surface mode
      // keeps the adaptive-quality optimization.
      // Read the live shader uniform rather than the initial renderMode prop:
      // the parent can switch modes without rebuilding the WebGL renderer.
      const isVolumeMode = material.uniforms.uIsoMode.value === 0;
      const interactionActive = !isVolumeMode && (
        interactionState.isDragging || wheelActive || controls.autoRotate
      );

      const desiredDpr = Math.max(
        MIN_PIXEL_RATIO,
        (interactionActive ? Math.min(baseDpr, 1) : baseDpr) * performanceState.scale,
      );

      const desiredSteps = interactionActive
        ? Math.max(96, Math.round(baseSteps * 0.55))
        : baseSteps;

      material.uniforms.uSteps.value = desiredSteps;

      if (
        !force &&
        Math.abs(
          desiredDpr - interactionState.dprApplied
        ) < 1e-6
      ) {
        return;
      }

      interactionState.dprApplied = desiredDpr;
      renderer.setPixelRatio(desiredDpr);

      const w = mount.clientWidth;
      const h = mount.clientHeight;

      if (w > 0 && h > 0) {
        renderer.setSize(w, h, false);
        // The drawing buffer grows with devicePixelRatio, but setSize(false)
        // does not update CSS sizing. Keep the canvas in the viewer's CSS
        // coordinate space instead of letting HiDPI stretch it past the host.
        renderer.domElement.style.width = `${w}px`;
        renderer.domElement.style.height = `${h}px`;
      }
    };

    const resize = () => {
      const w = mount.clientWidth;
      const h = mount.clientHeight;
      if (w <= 0 || h <= 0) return;
      setRendererQuality(true);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      requestRender();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    const onControlsStart = () => {
      interactionState.isDragging = true;
      requestRender();
    };

    const onControlsChange = () => {
      requestRender();
    };

    const onControlsEnd = () => {
      interactionState.isDragging = false;
      requestRender();
    };

    controls.addEventListener(
      "start",
      onControlsStart,
    );

    controls.addEventListener(
      "change",
      onControlsChange,
    );

    controls.addEventListener(
      "end",
      onControlsEnd,
    );

    // Volume mode needs unrestricted pitch, including rotations beyond
    // the top/bottom poles. Rotate the cube, not the OrbitControls camera.
    // Keeping the camera and controls.target untouched also prevents a jump
    // when the drag begins or ends.
    let volumeDrag: {
      pointerId: number;
      lastX: number;
      lastY: number;
    } | null = null;
    const dragCameraDirection = new THREE.Vector3();
    const dragScreenRight = new THREE.Vector3();
    const dragScreenUp = new THREE.Vector3();
    const dragYaw = new THREE.Quaternion();
    const dragPitch = new THREE.Quaternion();
    const dragRotation = new THREE.Quaternion();

    const onPointerDown = (event: PointerEvent) => {
      interactionState.isDragging = true;
      if (
        material.uniforms.uIsoMode.value === 0 &&
        event.button === 0 &&
        volumeDrag === null
      ) {
        volumeDrag = {
          pointerId: event.pointerId,
          lastX: event.clientX,
          lastY: event.clientY,
        };
        event.preventDefault();
        // Keep dragging if the pointer moves outside the canvas.
        renderer.domElement.setPointerCapture?.(event.pointerId);
      }
      requestRender();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!volumeDrag || event.pointerId !== volumeDrag.pointerId) return;

      const dx = event.clientX - volumeDrag.lastX;
      const dy = event.clientY - volumeDrag.lastY;
      volumeDrag.lastX = event.clientX;
      volumeDrag.lastY = event.clientY;
      if (dx === 0 && dy === 0) return;

      const volume = meshRef.current;
      if (!volume) return;

      event.preventDefault();
      camera.getWorldDirection(dragCameraDirection).normalize();
      dragScreenRight.crossVectors(dragCameraDirection, camera.up).normalize();
      dragScreenUp.copy(camera.up).normalize();

      const dragScale = 0.0075;
      dragYaw.setFromAxisAngle(dragScreenUp, dx * dragScale);
      dragPitch.setFromAxisAngle(dragScreenRight, dy * dragScale);
      dragRotation.multiplyQuaternions(dragYaw, dragPitch);
      volume.quaternion.premultiply(dragRotation);
      // renderFrame updates uInvModel from the rotated volume's world matrix
      // and updates the orientation gizmo from its quaternion.
      requestRender();
    };

    const onPointerUp = (event: PointerEvent) => {
      if (volumeDrag && event.pointerId === volumeDrag.pointerId) {
        volumeDrag = null;
        if (renderer.domElement.hasPointerCapture?.(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
      }
      interactionState.isDragging = false;
      requestRender();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();

      const cam = cameraRef.current;
      const ctrls = controlsRef.current;
      if (!cam || !ctrls) return;

      interactionState.lastWheelAt = performance.now();

      tmpDir.copy(cam.position).sub(ctrls.target);
      let currentDistance = tmpDir.length();
      if (!Number.isFinite(currentDistance) || currentDistance <= 1e-6) {
        currentDistance = 1;
        tmpDir.set(1, 0, 0);
      }

      if (!zoomState.hasTarget) {
        zoomState.targetDistance = currentDistance;
        zoomState.hasTarget = true;
      }

      const deltaNormalized =
        e.deltaMode === 1
          ? e.deltaY * 16
          : e.deltaMode === 2
            ? e.deltaY * 120
            : e.deltaY;

      const deltaClamped = Math.max(-240, Math.min(240, deltaNormalized));

      const zoomSensitivity = 0.0016;
      const factor = Math.exp(deltaClamped * zoomSensitivity);

      zoomState.targetDistance = clampFloat(
        zoomState.targetDistance * factor,
        ctrls.minDistance,
        ctrls.maxDistance,
      );

      if (material.uniforms.uIsoMode.value === 0) {
        // Volume mode draws every ray at full quality: an eased zoom would
        // draw some fifteen of those frames per wheel tick and freeze the
        // browser. The camera goes to the new distance at once (one frame).
        tmpDir.setLength(zoomState.targetDistance);
        cam.position.copy(ctrls.target).add(tmpDir);
        cam.updateProjectionMatrix();
        zoomState.hasTarget = false;
      }
      requestRender();
    };

    const resetView = () => {
      const cam = cameraRef.current;
      const ctrls = controlsRef.current;
      if (!cam || !ctrls) return;

      ctrls.target.set(0, 0, 0);
      cam.up.set(0, 1, 0);
      cam.position.set(1.8, 1.2, 1.8);
      cam.updateProjectionMatrix();
      zoomState.hasTarget = false;
      ctrls.update();
      requestRender();
    };

    resetViewRef.current = resetView;

    const applyCameraCommand = (command: VolumeCameraCommand) => {
      const cam = cameraRef.current;
      const ctrls = controlsRef.current;
      if (!cam || !ctrls) return;

      const target = ctrls.target.clone();
      const currentDistance = cam.position.distanceTo(target);
      const distance = Number.isFinite(currentDistance) && currentDistance > 0.1 ? currentDistance : 2.8;
      const direction = cameraPresetDirection(command.preset);

      cam.up.copy(cameraPresetUp(command.preset));
      cam.position.copy(target).addScaledVector(direction, distance);
      cam.updateProjectionMatrix();
      controls.autoRotate = false;
      zoomState.hasTarget = false;
      ctrls.update();
      requestRender();
    };

    applyCameraCommandRef.current = applyCameraCommand;

    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("pointerdown", onPointerDown, { capture: true });
    renderer.domElement.addEventListener("pointermove", onPointerMove, { capture: true });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    renderer.domElement.addEventListener("dblclick", resetView);

    // The document that shows the view: the page, or the external window it was moved to
    const viewDocument = () => mount.ownerDocument ?? document;
    let frameWindow: Window = window;

    const requestRender = () => {
      if (rafRef.current != null || viewDocument().visibilityState === "hidden") return;

      performanceState.requestedAt = performance.now();
      frameWindow = viewDocument().defaultView ?? window;
      rafRef.current = frameWindow.requestAnimationFrame(renderFrame);
    };

    // Without its graphics context the view would stay frozen: it is built again
    const onContextLost = (event: Event) => {
      event.preventDefault();
      onContextLostRef.current?.();
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);

    // A frame that comes long after it was asked for means the GPU is still
    // busy with the previous ones.
    const watchFrameDelay = () => {
      const delay = performance.now() - performanceState.requestedAt;
      if (delay < SLOW_FRAME_MS) {
        performanceState.slowFrames = 0;
        return;
      }
      performanceState.slowFrames += 1;
      if (
        performanceState.slowFrames >= SLOW_FRAMES_BEFORE_DOWNSCALE &&
        baseDpr * performanceState.scale > MIN_PIXEL_RATIO
      ) {
        performanceState.scale *= 0.7;
        performanceState.slowFrames = 0;
        setRendererQuality(true);
      }
    };

    requestRenderRef.current = requestRender;

    const onVisibilityChange = () => {
      if (viewDocument().visibilityState !== "hidden") requestRender();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);

    resize();

    function renderFrame() {
      rafRef.current = null;
      if (viewDocument().visibilityState === "hidden") return;

      const rendererNow = rendererRef.current;
      const sceneNow = sceneRef.current;
      const cameraNow = cameraRef.current;
      const controlsNow = controlsRef.current;

      if (
        !rendererNow ||
        !sceneNow ||
        !cameraNow ||
        !controlsNow
      ) {
        return;
      }

      const dt = Math.min(0.05, clock.getDelta());

      watchFrameDelay();
      setRendererQuality(false);

      const controlsChanged = controlsNow.update();

      if (zoomState.hasTarget) {
        tmpCamDir
          .copy(cameraNow.position)
          .sub(controlsNow.target);

        const distance = tmpCamDir.length();

        if (distance > 1e-6) {
          const targetDistance = clampFloat(
            zoomState.targetDistance,
            controlsNow.minDistance,
            controlsNow.maxDistance,
          );

          const smoothLambda = 14;
          const alpha =
            1 - Math.exp(-smoothLambda * dt);

          const nextDistance =
            distance +
            (targetDistance - distance) * alpha;

          tmpCamDir.setLength(nextDistance);

          tmpTarget.copy(controlsNow.target);

          cameraNow.position
            .copy(tmpTarget)
            .add(tmpCamDir);

          cameraNow.updateProjectionMatrix();

          if (
            Math.abs(
              targetDistance - nextDistance,
            ) < 0.0005
          ) {
            zoomState.hasTarget = false;
          }
        } else {
          zoomState.hasTarget = false;
        }
      }

      if (
        meshRef.current &&
        uInvModelRef.current
      ) {
        meshRef.current.updateMatrixWorld();

        uInvModelRef.current
          .copy(meshRef.current.matrixWorld)
          .invert();

        // The light follows the camera: its direction in the volume frame.
        lightDirLocal
          .copy(CAMERA_KEY_LIGHT)
          .applyQuaternion(cameraNow.quaternion)
          .applyQuaternion(lightRotation.copy(meshRef.current.quaternion).invert())
          .normalize();
        material.uniforms.uLightDir.value.copy(lightDirLocal);
      }

      orientationGizmo.updateOrientation(
        cameraNow.quaternion,
        meshRef.current?.quaternion,
      );
      rendererNow.render(sceneNow, cameraNow);

      const wheelActive =
        performance.now() -
        interactionState.lastWheelAt <
        160;

      // The wheel's short tail only matters to Surface mode, which raises its
      // quality again once the wheel stops; Volume mode never changes it.
      const surfaceWheelTail =
        wheelActive && material.uniforms.uIsoMode.value !== 0;

      const keepAnimating =
        controlsNow.autoRotate ||
        interactionState.isDragging ||
        surfaceWheelTail ||
        zoomState.hasTarget ||
        Boolean(controlsChanged);

      if (keepAnimating) {
        requestRender();
      }
    }

    // Renders the view again at a multiple of its screen size. The canvas is
    // transparent; the background shown behind it is painted in the image.
    const capture: VolumeImageCapture = async ({ scale, transparent }) => {
      const width = Math.max(1, mount.clientWidth);
      const height = Math.max(1, mount.clientHeight);
      const ratio = exportScale(width, height, scale, Math.min(8192, renderer.capabilities.maxTextureSize));
      try {
        renderer.setPixelRatio(ratio);
        renderer.setSize(width, height, false);
        mesh.updateMatrixWorld();
        uInvModel.copy(mesh.matrixWorld).invert();
        renderer.render(scene, camera);
        return await canvasToPng(renderer.domElement, transparent ? null : backgroundBehind(mount));
      } finally {
        setRendererQuality(true);
        requestRender();
      }
    };
    if (captureRefRef.current) captureRefRef.current.current = capture;

    cleanupRef.current = () => {
      if (captureRefRef.current?.current === capture) captureRefRef.current.current = null;
      if (rafRef.current != null) {
        frameWindow.cancelAnimationFrame(rafRef.current);
      }
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);

      ro.disconnect();

      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown, true);
      renderer.domElement.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      renderer.domElement.removeEventListener("dblclick", resetView);
      document.removeEventListener("visibilitychange", onVisibilityChange);

      controls.removeEventListener(
        "start",
        onControlsStart,
      );

      controls.removeEventListener(
        "change",
        onControlsChange,
      );

      controls.removeEventListener(
        "end",
        onControlsEnd,
      );

      requestRenderRef.current = () => { };
      resetViewRef.current = () => { };
      applyCameraCommandRef.current = () => { };

      controls.dispose();
      geometry.dispose();
      material.dispose();
      orientationGizmo.dispose();
      if (orientationGizmoRef.current === orientationGizmo) {
        orientationGizmoRef.current = null;
      }

      if (prevTexRef.current) {
        try {
          prevTexRef.current.dispose();
        } catch {
          // Ignore dispose errors.
        }
        prevTexRef.current = null;
      }

      if (prevRegionTexRef.current) {
        prevRegionTexRef.current.dispose();
        prevRegionTexRef.current = null;
      }

      scene.clear();

      if (renderer.domElement.parentElement === mount) {
        mount.removeChild(renderer.domElement);
      }

      renderer.dispose();
      // Hand the context back now, not when the page frees memory: browsers keep only a few
      renderer.forceContextLoss();

      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      meshRef.current = null;
      materialRef.current = null;
      uInvModelRef.current = null;
      rafRef.current = null;
    };
  }, [tex]);

  useEffect(() => {
    return () => cleanupRef.current?.();
  }, []);

  useEffect(() => {
    if (resetViewKey > 0) resetViewRef.current();
  }, [resetViewKey]);

  useEffect(() => {
    if (cameraCommand) applyCameraCommandRef.current(cameraCommand);
  }, [cameraCommand]);

  // updateAutoRotateWhenPropsChange
  useEffect(() => {
    const ctrls = controlsRef.current;
    if (!ctrls) return;
    ctrls.autoRotate = Boolean(autoRotate);
    ctrls.autoRotateSpeed = Number.isFinite(autoRotateSpeed) ? autoRotateSpeed : 0.8;
    requestRenderRef.current();
  }, [autoRotate, autoRotateSpeed]);

  useEffect(() => {
    const mat = materialRef.current;
    if (!tex || !mat) return;
    if (prevTexRef.current === tex) return;

    mat.uniforms.uTex.value = tex;
    mat.uniforms.uTexSize.value.set(dims.x, dims.y, dims.z);

    if (prevTexRef.current) {
      try {
        prevTexRef.current.dispose();
      } catch {
        // Ignore dispose errors.
      }
    }
    prevTexRef.current = tex;
    requestRenderRef.current();
  }, [tex, dims]);

  useEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;

    mat.uniforms.uRegionTex.value = regionTex ?? tex;
    mat.uniforms.uHasRegions.value = regionTex ? 1 : 0;

    if (
      prevRegionTexRef.current &&
      prevRegionTexRef.current !== regionTex
    ) {
      prevRegionTexRef.current.dispose();
    }

    prevRegionTexRef.current = regionTex;
    requestRenderRef.current();
  }, [regionTex, tex]);

  useEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;

    mat.uniforms.uDataMin.value = rangeMin;
    mat.uniforms.uDataMax.value = rangeMax;
    mat.uniforms.uIsoMin.value = isoMinNorm;
    mat.uniforms.uIsoMax.value = isoMaxNorm;
    mat.uniforms.uColorMode.value = colorModeId;
    mat.uniforms.uOpacity.value = opacity;
    mat.uniforms.uShell.value = shellClamped;
    mat.uniforms.uCmap.value = cmapId;
    mat.uniforms.uIsoMode.value =
      renderMode === "volume" ? 0 : 1;
    mat.uniforms.uRayMode.value = rayModeToId(rayMode);
    // Render mode is mutable without rebuilding the WebGL renderer, so its
    // interaction policy must follow the live mode too.
    if (controlsRef.current) {
      controlsRef.current.enableRotate = renderMode !== "volume";
    }

    requestRenderRef.current();
  }, [
    rangeMin,
    rangeMax,
    isoMinNorm,
    isoMaxNorm,
    opacity,
    shellClamped,
    cmapId,
    renderMode,
    rayMode,
    colorModeId,
  ]);

  useEffect(() => {
    orientationGizmoRef.current?.setClipBounds(normalizedClipBounds);

    const mat = materialRef.current;
    if (!mat) return;

    mat.uniforms.uClipMin.value.set(normalizedClipBounds.x[0], normalizedClipBounds.y[0], normalizedClipBounds.z[0]);
    mat.uniforms.uClipMax.value.set(normalizedClipBounds.x[1], normalizedClipBounds.y[1], normalizedClipBounds.z[1]);
    requestRenderRef.current();
  }, [normalizedClipBounds]);

  useEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;

    mat.uniforms.uSliceVisible.value.set(
      Number(sliceVisibility.x),
      Number(sliceVisibility.y),
      Number(sliceVisibility.z),
    );
    mat.uniforms.uSliceOpacity.value = clampFloat(slicePlaneOpacity, 0, 1);
    requestRenderRef.current();
  }, [
    sliceVisibility.x,
    sliceVisibility.y,
    sliceVisibility.z,
    slicePlaneOpacity,
  ]);

  useEffect(() => {
    meshRef.current?.scale.copy(scaleVec);
    requestRenderRef.current();
  }, [scaleVec]);

  if (!tex) return <div style={{ width: "100%", height: "100%" }} />;

  return (
    <div style={{ width: "100%", height: "100%", position: "relative" }}>
      {!webgl2Ok && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "color-mix(in srgb, var(--app-n-0) 92%, transparent)",
            zIndex: 2,
            fontSize: 14,
          }}
        >
          WebGL2 is required for GPU volume rendering.
        </div>
      )}
      <div
        ref={mountRef}
        style={{ width: "100%", height: "100%", position: "relative" }}
      />
    </div>
  );
}

function clampFloat(v: number, lo: number, hi: number) {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}

function cameraPresetDirection(preset: VolumeCameraCommand["preset"]): THREE.Vector3 {
  if (preset === "front") return new THREE.Vector3(0, 0, 1);
  if (preset === "back") return new THREE.Vector3(0, 0, -1);
  if (preset === "left") return new THREE.Vector3(-1, 0, 0);
  if (preset === "right") return new THREE.Vector3(1, 0, 0);
  if (preset === "top") return new THREE.Vector3(0, 1, 0);
  return new THREE.Vector3(0, -1, 0);
}

function cameraPresetUp(preset: VolumeCameraCommand["preset"]): THREE.Vector3 {
  if (preset === "top") return new THREE.Vector3(0, 0, -1);
  if (preset === "bottom") return new THREE.Vector3(0, 0, 1);
  return new THREE.Vector3(0, 1, 0);
}
