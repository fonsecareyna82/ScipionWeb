import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Box,
  Typography,
  CircularProgress,
  List,
  ListItemButton,
  ListItemText,
  Divider,
  ToggleButtonGroup,
  ToggleButton,
  TextField,
  MenuItem,
  Button,
  Paper,
  Slider,
  IconButton,
  Popover,
  Tooltip,
  Switch,
} from "@mui/material";
import { styled } from "@mui/material/styles";
import { VolumeHistogramPlot } from "./volume-histogram-plot";
import { useProjectService } from "@/ProjectServiceContext";
import { ZoomIn, Layers3, HelpCircle, BoxIcon, Table as TableLucide, Pause, Play, Maximize2, Minimize2, RotateCcw, Ruler, Camera, ChevronDown, ChevronRight } from "lucide-react";
import MeshVolumeView, { type MeshCameraState } from "./mesh-volume-view";
import {
  DEFAULT_MESH_RENDER_STYLE,
  meshUnitLength,
  type MeshBackground,
  type MeshLighting,
  type MeshProjection,
  type MeshRenderStyle,
} from "./mesh-render-style";
import useLiveSurfaces from "./use-live-surfaces";
import { downloadBlob, imageFileName, type VolumeImageCapture } from "./volume-image-export";
import type { SurfaceGrid } from "./surface-nets";
import GpuVolumeView, { type VolumeRayMode } from "./gpu-volume-view";
import { useClippingSliceImages } from "./use-clipping-slice-images";
import { HelpContent, type HelpEntry } from "./viewer-help";
import useVolumeRegions from "./use-volume-regions";
import {
  buildVolumeSliceOverlayObjectUrl,
  type VolumeColorMode,
  type VolumeRegionLabels,
  type VolumeRenderData,
} from "./volume-color-utils";
import {
  clearCachedEntries,
  storeCachedEntry,
  touchCachedEntry,
} from "./lru-object-cache";
import type { VolumeSurfaceMesh } from "@/services/ProjectService";
import type { AngularDistribution, AtomicModelForMap, AtomicModelMove, AtomicModelPartRef, ProjectAtomicModel, ProjectionAlignedSet, ProjectVolumeOutput, VolumeSurfaceColorSource } from "@/api/projects";
import { MetadataViewer } from "./metadata-viewer";
import ExternalViewersBar from "./ExternalViewersBar";
import AtomicBFactorLegend from "./atomic-bfactor-legend";
import {
  atomicPartJoins,
  isIdentityAtomicMove,
  movedAtomPositions,
  type AtomicMovePart,
  type AtomicMoveStep,
} from "./atomic-model-render";
import {
  MAX_DRAWN_BONDS,
  clampNormalized,
  createFullVolumeClipBounds,
  type VolumeAxis,
  type VolumeCameraCommand,
  type VolumeCameraPreset,
  type VolumeClipBounds,
  type VolumeSliceVisibility,
} from "./volume-3d-types";

type VolumeViewerProps = {
  projectId: string | number;
  protocolId: string | number;
  outputName: string;
  protocolLabel?: string;
  pointerClass?: string;
  selectedVolumeId?: string | number | null;
  onVolumeSelect?: (volume: VolumeLite) => void;
  onSelectedVolumeChange?: (volume: VolumeLite | null) => void;
  reviewedScipionItemIds?: Array<string | number>;
  reviewFilter?: "all" | "pending" | "reviewed";
  matchingReviewScipionItemIds?: Array<string | number>;
  nextUnreviewedRequest?: number;
  hideMetadataAction?: boolean;
  active?: boolean;
  // Open in 3D with this atomic model of the project already drawn over the map (and the map see-through)
  initialAtomicModel?: { protocolId: string; outputName: string; itemId?: string | null } | null;
};

export type VolumeLite = {
  id: string | number;
  scipionItemId?: string | number | null;
  label?: string;
  name?: string;
  tomoId?: string | number | null;
  tsId?: string | number | null;
};

type HistogramData = {
  binEdges: number[];
  counts: number[];
};

type ViewMode = "slices" | "map3d" | "metadata";
type ThrMode = "percentile" | "absolute";
type RightTab = "ctrl" | "appearance" | "overlays" | "hist";
type Interp2d = "nearest" | "linear" | "high";
type RenderMode3d = "volume" | "surface" | "mesh";
// Largest side of the reduced map used for the surfaces computed in the browser.
const LIVE_SURFACE_MAX_DIM = 128;
type MeshColorMode3d = "solid" | "density" | "components" | "radial" | "height" | "localResolution";

// The output most likely to be a local resolution map, proposed when coloring by one
const RESOLUTION_MAP_NAME = /resol|locres|local.?res|resmap|monores|deepres|blocres/i;
type SliceLayoutMode = "single" | "triple";
type OrthoAxis = VolumeAxis;
type OrthoPosition = Partial<Record<"x" | "y" | "z", number>>;
type VoxelScale = Record<"x" | "y" | "z", number> & { unit: "Å" | "px" };
type MeasurementPoint = { x: number; y: number };
type SliceMeasurement = { start: MeasurementPoint; end: MeasurementPoint };
type OrthoViewport = {
  zoom: number;
  center: Record<"x" | "y" | "z", number>;
};

type SliceImageState = {
  url: string | null;
  /** The volume the shown slice belongs to (the previous one, for a moment, after choosing another). */
  urlVolumeId: string | number | null;
  loading: boolean;
  error: string | null;
};

type SliceImageCacheEntry = {
  url: string;
  revoke: () => void;
};

type SliceImageCache = Map<string, SliceImageCacheEntry>;

const DEFAULT_AXIS: "z" | "y" | "x" = "z";
const DEFAULT_ORTHO_VIEWPORT: OrthoViewport = {
  zoom: 1,
  center: { x: 0.5, y: 0.5, z: 0.5 },
};
const CMAP_OPTIONS = [
  "gray",
  "viridis",
  "magma",
  "plasma",
  "inferno",
  "cividis",
  "turbo",
];

const SURFACE_MAX_TRIANGLES = 500000;
const SURFACE_REQUEST_TIMEOUT_MS = 30000;
const SLICE_SLIDER_THROTTLE_MS = 80;
const SLICE_IMAGE_CACHE_MAX_ITEMS = 48;
const SLICE_NEIGHBOR_PREFETCH_OFFSETS = [-2, -1, 1, 2];
const SLICE_NEIGHBOR_PREFETCH_DEBOUNCE_MS = 150;

const SLICE_PREVIEW_MAX_SIDE = 768;
const SLICE_PREVIEW_FORMAT = "webp" as const;
const SLICE_PREVIEW_QUALITY = 75;

const SLICE_DRAG_PREVIEW_MAX_SIDE = 512;
const SLICE_DRAG_PREVIEW_QUALITY = 70;

// Lines drawn over the slices keep their width on screen: given in image units
// they grew with every pixel of a small volume.
const SLICE_LINE_PX = 1.5;
const SLICE_CROSS_DOT_PX = 6;
const MEASUREMENT_LINE_PX = 2.5;
const MEASUREMENT_DOT_PX = 7;
// The measured distance: its text size and its gap from the line, in screen pixels
const MEASUREMENT_LABEL_PX = 13;
const MEASUREMENT_LABEL_GAP_PX = 8;

function screenStroke(widthPx: number) {
  return { strokeWidth: widthPx, vectorEffect: "non-scaling-stroke" as const };
}

/** A dot of a fixed size on screen: a zero-length line with round caps. */
function ScreenDot({ x, y, diameterPx, color }: { x: number; y: number; diameterPx: number; color: string }) {
  return (
    <line x1={x} y1={y} x2={x} y2={y} stroke={color} strokeLinecap="round" {...screenStroke(diameterPx)} />
  );
}

const SLICE_WINDOW_LOW_QUANTILE = 0.005;
const SLICE_WINDOW_HIGH_QUANTILE = 0.995;
const EMPTY_REVIEWED_SCIPION_ITEM_IDS: Array<string | number> = [];

const ORTHO_AXIS_COLORS = {
  x: "#ef4444",
  y: "#22c55e",
  z: "#3b82f6",
} as const;

const CAMERA_PRESET_LABELS: Array<{ value: VolumeCameraPreset; label: string }> = [
  { value: "front", label: "Front (+Z)" },
  { value: "back", label: "Back (−Z)" },
  { value: "left", label: "Left (−X)" },
  { value: "right", label: "Right (+X)" },
  { value: "top", label: "Top (+Y)" },
  { value: "bottom", label: "Bottom (−Y)" },
];


const HELP_TEXT: Record<string, HelpEntry> = {
  maxDim3d: {
    title: "Quality",
    text: "How much of the map is loaded for the 3D view. Higher quality looks finer but takes longer to load.",
    options: [
      ["Fast", "up to 128 voxels per side."],
      ["Balanced", "up to 256 voxels per side."],
      ["High", "up to 384 voxels per side."],
      ["Maximum", "up to 512 voxels per side."],
    ],
  },
  method3d: {
    title: "Method",
    text: "How the map is reduced for the 3D view.",
    options: [
      ["binning", "averages neighbouring voxels: smoother."],
      ["stride", "keeps one voxel of every few: the fastest."],
      ["none", "the original grid, only when the map is already small enough."],
    ],
  },
  colorMode3d: {
    title: "Coloring",
    options: [
      ["Solid", "one color for the whole surface."],
      ["Density", "colored by the map value at each point."],
      ["Regions", "each separate piece gets its own color."],
      ["Radial", "colored by the distance from the centre."],
      ["Height", "colored from bottom to top."],
      ["Local resolution", "colored by a local resolution map of the project: blue where it is best, red where it is worst."],
    ],
    note: "Radial, Height and Local resolution are for the surface and mesh only.",
  },
  resolutionMap3d: {
    title: "Resolution map",
    text: "The map whose values color the surface, usually the local resolution map of this map. It must have the same box.",
    note: "Gray points have no estimate (outside its mask).",
  },
  angularDistribution3d: {
    title: "Angular distribution",
    text: "Spikes around the map show from which directions the particles of a refinement were seen: the longer and redder, the more particles.",
    note: "Directions without spikes were never seen; a map refined from few directions is stretched along the missing ones.",
  },
  atomicModel3d: {
    title: "Atomic model",
    text: "An atomic model of the project drawn over the map, placed with the map's origin.",
    note: "Lower the opacity of the map to see the atoms inside it.",
  },
  atomicMove3d: {
    title: "Move by hand",
    text: "Fit the model into the map yourself.",
    options: [
      ["Whole model", "moves every atom."],
      ["One chain", "moves a chain; the others stay where they are."],
      ["Residues", "moves residues from-to of a chain as a block; the joins with the rest of the chain stretch, and their lengths are shown (refine the model afterwards to mend them)."],
      ["Hinge", "turns the side of a chain after (or before) a residue about that residue, so the chain stays joined; it only turns."],
      ["Drag", "turns what moves about its centre (a hinge about its residue)."],
      ["Shift + drag", "shifts it."],
      ["Right drag and wheel", "still move and zoom the view."],
      ["Fit to map", "after placing it by hand, moves what is chosen to where its atoms sit on the highest density nearby (a hinge only turns). Place it roughly first: it finds the nearest fit, not one far away."],
      ["Undo / Reset", "take back the last move (also a fit), or all of them."],
      ["Save as new model", "writes the moved model as a new run of the project, linked to this map."],
    ],
    note: "The original model is never changed.",
  },
  atomicRepresentation3d: {
    title: "Show",
    options: [
      ["backbone", "a tube through the chain of each molecule."],
      ["sticks", "every bond (very large models are drawn as backbone)."],
    ],
  },
  atomicColor3d: {
    title: "Model color",
    options: [
      ["Chain", "each chain its own color."],
      ["Element", "carbon gray, nitrogen blue, oxygen red, sulfur yellow, phosphorus orange."],
      ["B-factor", "how much each atom moves, as written in the file: blue the most ordered, red the most flexible."],
    ],
    note: "B-factor colors span 96% of the atoms; the few beyond take the end colors.",
  },
  angularSpikeLength3d: {
    title: "Spike length",
    text: "The length of the longest spike, as a fraction of the box radius.",
  },
  resolutionRange3d: {
    title: "Resolution range",
    text: "The resolutions (Å) of the first and last color.",
    note: "Narrow it to see the differences where the resolution is best.",
  },
  lighting3d: {
    title: "Lighting",
    options: [
      ["Default", "a main light with soft shadows."],
      ["Full", "brighter, with deeper shadows and highlights."],
      ["Soft", "mostly even light: shows the cavities."],
      ["Flat", "no shading; best with silhouettes."],
    ],
  },
  outline3d: {
    title: "Silhouettes",
    text: "Draws a line where the surface hides what is behind it, as molecular viewers do.",
    options: [
      ["Off", "no line."],
      ["Thin / Medium / Thick", "the width of the line."],
    ],
  },
  background3d: {
    title: "Background",
    text: "The color behind the map.",
    options: [
      ["Light", "light gray."],
      ["White", "plain white, good for figures."],
      ["Black", "plain black."],
      ["Gradient", "light at the top, darker at the bottom."],
    ],
  },
  depthCue3d: {
    title: "Depth cue",
    text: "Fades the farther parts of the surface into the background to show depth.",
  },
  projection3d: {
    title: "Projection",
    options: [
      ["persp.", "nearer parts look larger, as the eye sees."],
      ["ortho.", "sizes are kept: better to compare distances."],
    ],
  },
  rayMode3d: {
    title: "Rays",
    options: [
      ["blend", "adds up the density along each ray."],
      ["MIP", "the brightest density along each ray: good for tomograms and weak features."],
      ["iso", "a lit surface where the density first passes the lower end of the density window."],
    ],
  },
  innerSurface3d: {
    title: "Inner surface",
    text: "A second, opaque surface at a higher level inside the main one.",
    note: "Lower the opacity of the main surface to see it. It is computed in the browser from a reduced copy of the map.",
  },
  caps3d: {
    title: "Caps",
    text: "Closes the surface where the clipping planes cut it, so the cut part of the map looks solid.",
  },
  surfaceColor3d: {
    title: "Surface color",
    text: "The color of the surface in Solid coloring.",
    options: [["Reset", "back to the tint of the colormap."]],
  },
  colormap3d: {
    title: "Colormap",
    text: "The colors used by Solid and Density coloring.",
    note: "Regions makes its own colors.",
  },
  opacity3d: {
    title: "Opacity",
    text: "How solid the map looks. Lower it to see through the map, for example the atoms of a model inside it.",
  },
  thrMode: {
    title: "Threshold mode",
    options: [
      ["Percentile", "the limits are histogram percentiles."],
      ["Absolute", "the limits are real map values."],
    ],
  },
  thrPct: { title: "Percentile range", text: "The map is drawn between these percentiles (0–100)." },
  thrAbs: { title: "Value range", text: "Voxels outside this range are not drawn." },
  surfaceCount: { title: "Surfaces", text: "Number of surfaces in the simple fallback view." },
  sliceColorOverlay: {
    title: "Color overlay",
    text: "Colors the slice with the same coloring as the 3D view.",
    options: [
      ["off", "the plain gray slice."],
      ["solid", "one tint over the slice."],
      ["density", "colored by the map value."],
      ["regions", "each separate piece its own color."],
    ],
  },
  volumeWindow3d: {
    title: "Density window",
    text: "The range of values (as percentiles) that the volume view draws.",
    note: "A narrower window near the top shows only the strongest density.",
  },
  isoRenderMode3d: {
    title: "Mode",
    options: [
      ["volume", "the density drawn as a cloud, ray by ray."],
      ["surface", "a shaded surface at the contour level."],
      ["mesh", "the same surface as a wireframe."],
    ],
  },
  axis: { title: "Axis", options: [["Z / Y / X", "the axis the slices are taken along."]] },
  sliceLayout: {
    title: "Layout",
    options: [
      ["single", "one slice at a time."],
      ["3 Views", "the Z, Y and X slices at once, linked by a crosshair."],
    ],
  },
  sliceIndex: { title: "Slice", text: "Which slice along the chosen axis." },
  sliceIndexZ: { title: "Z slice", text: "Which Z slice (the XY plane)." },
  sliceIndexY: { title: "Y slice", text: "Which Y slice (the XZ plane)." },
  sliceIndexX: { title: "X slice", text: "Which X slice (the YZ plane)." },
  colormap2d: { title: "Colormap", text: "The colors used to draw the slices." },
  histogram: { title: "Histogram", text: "How the values of the selected map are spread." },
  interp2d: {
    title: "Interpolation",
    text: "How slices look when zoomed in.",
    options: [
      ["nearest", "square pixels."],
      ["linear", "smooth."],
      ["high", "the smoothest."],
    ],
  },
  sharpen2d: {
    title: "Sharpen",
    text: "A light sharpening of the slice shown. Only the display changes.",
  },
  brightness2d: {
    title: "Brightness",
    text: "100% leaves the slice as it is. Only the display changes; nothing is loaded again.",
  },
  contrast2d: {
    title: "Contrast",
    text: "100% leaves the slice as it is. Only the display changes; nothing is loaded again.",
  },
  pan2d: { title: "Move", text: "Ctrl + drag or the middle button moves the slice. Fit puts it back." },
  zoom2d: { title: "Zoom", text: "The mouse wheel zooms. Double-click fits the slice again." },
  surfaceLevel3d: {
    title: "Contour",
    text: "The map value where the surface is drawn.",
    options: [
      ["Lower", "shows more density, also weaker parts and noise."],
      ["Higher", "keeps only the strongest density."],
    ],
    note: "The map itself is not changed.",
  },
  hideDust3d: {
    title: "Hide dust",
    text: "Removes small loose pieces of surface.",
    options: [
      ["Off", "every piece is shown."],
      ["Light / Standard / Strong", "removes small, medium or larger pieces."],
    ],
    note: "Standard suits most maps; turn it off when small separate densities matter.",
  },
  surfaceSmoothing3d: {
    title: "Smoothing",
    text: "Smooths the drawn surface while keeping its overall shape.",
    options: [
      ["Off", "the surface as computed."],
      ["Low / Medium / High", "more and more smoothing."],
    ],
    note: "The map itself is not changed.",
  },
  cameraPreset3d: {
    title: "View",
    text: "Turns the camera to look along one of the map axes. Nothing is loaded again.",
  },
  clipping3d: {
    title: "Clipping",
    text: "Draws only the part of the map between the X, Y and Z limits; the rest is not drawn at all.",
    options: [
      ["Show slices", "the map density on the two cut faces of that axis."],
      ["Reset", "the whole map again."],
    ],
  },
  slicePlanes3d: {
    title: "Clipping slices",
    text: "Shows the density on the two cut faces of each axis that has slices on. Move the limits to choose the cuts.",
  },
  slicePlaneOpacity3d: {
    title: "Slice opacity",
    text: "How solid the density on the cut faces looks.",
  },
};

const SliceSlider = styled(Slider)(({ theme }) => ({
  height: 2,
  paddingTop: 14,
  paddingBottom: 30,
  "& .MuiSlider-thumb": { width: 14, height: 14 },
  "& .MuiSlider-valueLabel": {
    top: "unset",
    bottom: -26,
    transform: "translateY(0) scale(1)",
    background: "transparent",
    color: theme.palette.text.secondary,
    fontSize: "0.75rem",
    fontWeight: 500,
    "&:before": { display: "none" },
  },
  "& .MuiSlider-valueLabel.MuiSlider-valueLabelOpen": {
    transform: "translateY(0) scale(1)",
  },
}));

export default function VolumeViewer({
  projectId,
  protocolId,
  outputName,
  pointerClass,
  selectedVolumeId,
  onVolumeSelect,
  onSelectedVolumeChange,
  reviewedScipionItemIds = EMPTY_REVIEWED_SCIPION_ITEM_IDS,
  reviewFilter = "all",
  matchingReviewScipionItemIds,
  nextUnreviewedRequest = 0,
  hideMetadataAction = false,
  active = true,
  initialAtomicModel = null,
}: VolumeViewerProps) {
  const svc = useProjectService();

  const projectIdNum = useMemo(() => Number(projectId), [projectId]);
  const protocolIdNum = useMemo(() => Number(protocolId), [protocolId]);
  const pClass = useMemo(() => String(pointerClass), [pointerClass]);

  const canOpenMetadata = useMemo(() => {
    return Number.isFinite(projectIdNum) && Number.isFinite(protocolIdNum);
  }, [projectIdNum, protocolIdNum]);

  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [volumes, setVolumes] = useState<VolumeLite[]>([]);
  const [selectedId, setSelectedId] = useState<string | number | null>(null);
  const handledNextUnreviewedRequest = useRef(nextUnreviewedRequest);
  const reviewedIdSet = useMemo(
    () => new Set(reviewedScipionItemIds.map(String)),
    [reviewedScipionItemIds],
  );
  const matchingReviewIdSet = useMemo(
    () => matchingReviewScipionItemIds == null ? null : new Set(matchingReviewScipionItemIds.map(String)),
    [matchingReviewScipionItemIds],
  );
  const visibleVolumes = useMemo(() => {
    return volumes.filter((volume) => {
      const reviewed = volume.scipionItemId != null && reviewedIdSet.has(String(volume.scipionItemId));
      const matchesStatus = reviewFilter === "all" || (reviewFilter === "reviewed" ? reviewed : !reviewed);
      const matchesAdvancedCriteria = matchingReviewIdSet == null || (
        volume.scipionItemId != null && matchingReviewIdSet.has(String(volume.scipionItemId))
      );
      return matchesStatus && matchesAdvancedCriteria;
    });
  }, [matchingReviewIdSet, reviewFilter, reviewedIdSet, volumes]);

  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [metaVolumeId, setMetaVolumeId] = useState<string | number | null>(null);

  const [histogram, setHistogram] = useState<HistogramData | null>(null);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState<string | null>(null);
  const [showHistogram, setShowHistogram] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>(initialAtomicModel ? "map3d" : "slices");
  const [rightTab, setRightTab] = useState<RightTab>("ctrl");

  const [sliceLayoutMode, setSliceLayoutMode] =
    useState<SliceLayoutMode>("triple");

  const [axis, setAxis] = useState<"z" | "y" | "x">(DEFAULT_AXIS);
  const [sliceIndex, setSliceIndex] = useState(0);
  const throttledSliceIndex = useThrottledValue(sliceIndex, SLICE_SLIDER_THROTTLE_MS);

  const [sliceIndexZ, setSliceIndexZ] = useState(0);
  const [sliceIndexY, setSliceIndexY] = useState(0);
  const [sliceIndexX, setSliceIndexX] = useState(0);
  const [focusedOrthoAxis, setFocusedOrthoAxis] = useState<OrthoAxis | null>(null);
  const [measurementMode, setMeasurementMode] = useState(false);

  const [draggingSlice, setDraggingSlice] = useState<null | "single" | "z" | "y" | "x" | "crosshair">(null);

  const throttledSliceIndexZ = useThrottledValue(sliceIndexZ, SLICE_SLIDER_THROTTLE_MS);
  const throttledSliceIndexY = useThrottledValue(sliceIndexY, SLICE_SLIDER_THROTTLE_MS);
  const throttledSliceIndexX = useThrottledValue(sliceIndexX, SLICE_SLIDER_THROTTLE_MS);

  const effectiveSliceIndex =
    draggingSlice === "single" ? throttledSliceIndex : sliceIndex;

  const effectiveSliceIndexZ =
    draggingSlice === "z" || draggingSlice === "crosshair" ? throttledSliceIndexZ : sliceIndexZ;

  const effectiveSliceIndexY =
    draggingSlice === "y" || draggingSlice === "crosshair" ? throttledSliceIndexY : sliceIndexY;

  const effectiveSliceIndexX =
    draggingSlice === "x" || draggingSlice === "crosshair" ? throttledSliceIndexX : sliceIndexX;

  const [colormap, setColormap] = useState<string>("gray");
  const [interp2d, setInterp2d] = useState<Interp2d>("linear");
  const [sharpen2d, setSharpen2d] = useState(false);
  const [brightness2d, setBrightness2d] = useState(0);
  const [contrast2d, setContrast2d] = useState(1);
  const [sliceOverlayEnabled, setSliceOverlayEnabled] =
    useState(false);

  const [pan2d, setPan2d] = useState<{ x: number; y: number }>({ x: 0, y: 0 });


  const [sliceReloadNonce, setSliceReloadNonce] = useState(0);
  const sliceImageCacheRef = useRef<SliceImageCache>(new Map());
  const bumpSliceReload = useCallback(() => {
    setSliceReloadNonce((n) => n + 1);
  }, []);

  const [mapLoading, setMapLoading] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [gpuError, setGpuError] = useState<string | null>(null);
  const [mapData, setMapData] =
    useState<VolumeRenderData | null>(null);

  const mapDataKeyRef = useRef("");

  const [surfaceMesh, setSurfaceMesh] = useState<VolumeSurfaceMesh | null>(null);
  const surfaceDataKeyRef = useRef("");
  const meshCameraStateRef = useRef<MeshCameraState | null>(null);
  const [surfaceLevel3d, setSurfaceLevel3d] = useState<number | null>(null);
  const [surfaceResolvedLevel, setSurfaceResolvedLevel] = useState<number | null>(null);
  const [surfaceLevelRange, setSurfaceLevelRange] = useState<[number, number] | null>(null);
  const [surfaceDust3d, setSurfaceDust3d] = useState(0);
  const [surfaceSmoothing3d, setSurfaceSmoothing3d] = useState(4);


  const [surfaceRefreshing, setSurfaceRefreshing] = useState(false);
  const [surfaceRefreshError, setSurfaceRefreshError] = useState<string | null>(null);
  const surfaceAbortRef = useRef<AbortController | null>(null);
  const surfaceRequestSeqRef = useRef(0);
  const surfaceRequestKeyRef = useRef("");

  const volumeAbortRef = useRef<AbortController | null>(null);
  const volumeRequestSeqRef = useRef(0);

  const [maxDim3d, setMaxDim3d] = useState(256);
  const [method3d, setMethod3d] = useState<"none" | "binning" | "stride">("stride");

  const [surfaceCount, setSurfaceCount] = useState(3);
  const [opacity3d, setOpacity3d] = useState(initialAtomicModel ? 0.5 : 1);
  const [rayMode3d, setRayMode3d] = useState<VolumeRayMode>("dvr");
  const [meshStyle3d, setMeshStyle3d] = useState<MeshRenderStyle>(DEFAULT_MESH_RENDER_STYLE);
  // A reduced copy of the map, to follow the threshold and draw the inner
  // level in the browser. Loaded the first time either is used.
  const [liveGrid, setLiveGrid] = useState<SurfaceGrid | null>(null);
  const [liveGridWanted, setLiveGridWanted] = useState(false);
  const [surfacePreviewLevel, setSurfacePreviewLevel] = useState<number | null>(null);
  const [surfacePreviewCommitted, setSurfacePreviewCommitted] = useState(false);
  const [innerSurfaceEnabled3d, setInnerSurfaceEnabled3d] = useState(false);
  const [innerSurfaceLevel3d, setInnerSurfaceLevel3d] = useState<number | null>(null);
  const [innerSurfaceColor3d, setInnerSurfaceColor3d] = useState("#e8a33d");
  const opacityBeforeInnerRef = useRef<number | null>(null);
  const captureImage3dRef = useRef<VolumeImageCapture | null>(null);
  const [imageMenuAnchor, setImageMenuAnchor] = useState<HTMLElement | null>(null);
  const [imageScale3d, setImageScale3d] = useState(2);
  const [imageTransparent3d, setImageTransparent3d] = useState(false);
  const [imageSaving3d, setImageSaving3d] = useState(false);
  const [imageError3d, setImageError3d] = useState<string | null>(null);
  const updateMeshStyle3d = useCallback(
    (patch: Partial<MeshRenderStyle>) => setMeshStyle3d((current) => ({ ...current, ...patch })),
    [],
  );
  const [colormap3d, setColormap3d] = useState<string>("viridis");
  const [colorMode3d, setColorMode3d] = useState<MeshColorMode3d>("solid");

  const [thrMode, setThrMode] = useState<ThrMode>("percentile");
  const [thrPct, setThrPct] = useState<[number, number]>([55, 98]);
  const [thrAbs, setThrAbs] = useState<[number, number]>([0, 1]);

  const [renderMode3d, setRenderMode3d] =
    useState<RenderMode3d>("surface");

  const usesSurfaceMesh3d = renderMode3d === "surface" || renderMode3d === "mesh";
  // Radial, height and local resolution colorings exist only for the surface; elsewhere it is solid.
  const volumeColorMode3d: VolumeColorMode =
    colorMode3d === "radial" || colorMode3d === "height" || colorMode3d === "localResolution" ? "solid" : colorMode3d;

  // Coloring the surface by another map of the project (a local resolution map)
  const coloringByResolution = usesSurfaceMesh3d && colorMode3d === "localResolution";
  const [resolutionOutputs, setResolutionOutputs] = useState<ProjectVolumeOutput[] | null>(null);
  const [resolutionOutputsError, setResolutionOutputsError] = useState<string | null>(null);
  const [resolutionSourceKey, setResolutionSourceKey] = useState("");
  const [resolutionLimits, setResolutionLimits] = useState<[number, number] | null>(null);
  const resolutionColorBy = useMemo<VolumeSurfaceColorSource | undefined>(() => {
    if (!coloringByResolution || !resolutionSourceKey) return undefined;
    const separator = resolutionSourceKey.indexOf("|");
    return {
      protocolId: resolutionSourceKey.slice(0, separator),
      outputName: resolutionSourceKey.slice(separator + 1),
      volumeId: "0",
    };
  }, [coloringByResolution, resolutionSourceKey]);
  const colorByKey = resolutionColorBy ? `${resolutionColorBy.protocolId}|${resolutionColorBy.outputName}` : "";

  useEffect(() => {
    if (!coloringByResolution || resolutionOutputs !== null) return;
    if (typeof svc?.fetchProjectVolumeOutputs !== "function") {
      setResolutionOutputs([]);
      return;
    }
    let cancelled = false;
    svc.fetchProjectVolumeOutputs(projectId)
      .then((outputs) => {
        if (cancelled) return;
        const candidates = outputs.filter(
          (item) => !(String(item.protocolId) === String(protocolId) && item.outputName === outputName),
        );
        setResolutionOutputs(candidates);
        setResolutionOutputsError(null);
        const suggested = candidates.find((item) => RESOLUTION_MAP_NAME.test(`${item.outputName} ${item.protocolLabel}`));
        if (suggested) {
          setResolutionSourceKey((current) => current || `${suggested.protocolId}|${suggested.outputName}`);
        }
      })
      .catch((error: any) => {
        if (cancelled) return;
        setResolutionOutputs([]);
        setResolutionOutputsError(error?.message || "The maps of the project could not be read");
      });
    return () => {
      cancelled = true;
    };
  }, [coloringByResolution, resolutionOutputs, svc, projectId, protocolId, outputName]);

  // Spikes around the surface showing from which directions the particles of a refinement were seen
  const [angularSets, setAngularSets] = useState<ProjectionAlignedSet[] | null>(null);
  const [angularSetsError, setAngularSetsError] = useState<string | null>(null);
  const [angularSourceKey, setAngularSourceKey] = useState("");
  const [angularDistribution, setAngularDistribution] = useState<AngularDistribution | null>(null);
  const [angularLoading, setAngularLoading] = useState(false);
  const [angularError, setAngularError] = useState<string | null>(null);
  const [angularSpikeLength, setAngularSpikeLength] = useState(0.4);
  const wantsAngularSets = usesSurfaceMesh3d && viewMode === "map3d" && rightTab === "overlays";

  // Overlays exist only over the 3D map
  useEffect(() => {
    if (viewMode !== "map3d" && rightTab === "overlays") setRightTab("ctrl");
  }, [viewMode, rightTab]);

  // In the surface, a solid color has its own picker and Regions or a resolution map bring their colors
  const showColormap3d =
    colorMode3d !== "components" && !coloringByResolution && !(usesSurfaceMesh3d && colorMode3d === "solid");

  useEffect(() => {
    if (!wantsAngularSets || angularSets !== null) return;
    if (typeof svc?.fetchProjectProjectionAlignedSets !== "function") {
      setAngularSets([]);
      return;
    }
    let cancelled = false;
    svc.fetchProjectProjectionAlignedSets(projectId)
      .then((sets) => {
        if (cancelled) return;
        // The particles refined together with this map first
        const own = sets.filter((item) => String(item.protocolId) === String(protocolId));
        setAngularSets([...own, ...sets.filter((item) => String(item.protocolId) !== String(protocolId))]);
        setAngularSetsError(null);
      })
      .catch((error: any) => {
        if (cancelled) return;
        setAngularSets([]);
        setAngularSetsError(error?.message || "The aligned particles of the project could not be read");
      });
    return () => {
      cancelled = true;
    };
  }, [wantsAngularSets, angularSets, svc, projectId, protocolId]);

  useEffect(() => {
    setAngularDistribution(null);
    setAngularError(null);
    if (!angularSourceKey || typeof svc?.fetchAngularDistribution !== "function") {
      setAngularLoading(false);
      return;
    }
    const separator = angularSourceKey.indexOf("|");
    let cancelled = false;
    setAngularLoading(true);
    svc.fetchAngularDistribution(projectId, angularSourceKey.slice(0, separator), angularSourceKey.slice(separator + 1))
      .then((distribution) => {
        if (!cancelled) setAngularDistribution(distribution);
      })
      .catch((error: any) => {
        if (!cancelled) setAngularError(error?.message || "The angular distribution could not be computed");
      })
      .finally(() => {
        if (!cancelled) setAngularLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [angularSourceKey, svc, projectId]);

  // An atomic model of the project drawn over the surface
  const [atomicModels, setAtomicModels] = useState<ProjectAtomicModel[] | null>(null);
  const [atomicModelsError, setAtomicModelsError] = useState<string | null>(null);
  const [atomicKey, setAtomicKey] = useState(() => (initialAtomicModel ? atomicModelKey({ ...initialAtomicModel }) : ""));
  const [atomicData, setAtomicData] = useState<AtomicModelForMap | null>(null);
  const [atomicLoading, setAtomicLoading] = useState(false);
  const [atomicError, setAtomicError] = useState<string | null>(null);
  // The model moved by hand over the map: every drag (what it moved and how), to take them back one by one
  const [atomicMoveEnabled, setAtomicMoveEnabled] = useState(false);
  const [atomicPartChoice, setAtomicPartChoice] = useState<AtomicPartChoice>(DEFAULT_ATOMIC_PART_CHOICE);
  const [atomicSteps, setAtomicSteps] = useState<AtomicMoveStep[]>([]);
  const atomicMoved = atomicSteps.length > 0;
  const atomicMovePart = useMemo(() => atomicPartFromChoice(atomicPartChoice), [atomicPartChoice]);
  const atomicJoins = useMemo(() => {
    if (!atomicData || !atomicMovePart || atomicMovePart.kind !== "residues") return [];
    return atomicPartJoins({ ...atomicData, positions: movedAtomPositions(atomicData, atomicSteps) }, atomicMovePart);
  }, [atomicData, atomicMovePart, atomicSteps]);
  const [atomicFitSaving, setAtomicFitSaving] = useState(false);
  const [atomicMapFitting, setAtomicMapFitting] = useState(false);
  const [atomicFitMessage, setAtomicFitMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [atomicStyle, setAtomicStyle] = useState<{ representation: "backbone" | "sticks"; colorBy: "chain" | "element" | "bfactor" }>({
    representation: "backbone",
    colorBy: "chain",
  });

  useEffect(() => {
    if ((!wantsAngularSets && !atomicKey) || atomicModels !== null) return;
    if (typeof svc?.fetchProjectAtomicModels !== "function") {
      setAtomicModels([]);
      return;
    }
    let cancelled = false;
    svc.fetchProjectAtomicModels(projectId)
      .then((models) => {
        if (cancelled) return;
        setAtomicModels(models);
        setAtomicModelsError(null);
      })
      .catch((error: any) => {
        if (cancelled) return;
        setAtomicModels([]);
        setAtomicModelsError(error?.message || "The atomic models of the project could not be read");
      });
    return () => {
      cancelled = true;
    };
  }, [wantsAngularSets, atomicKey, atomicModels, svc, projectId]);

  useEffect(() => {
    setAtomicData(null);
    setAtomicError(null);
    setAtomicSteps([]);
    setAtomicMapFitting(false);
    setAtomicMoveEnabled(false);
    setAtomicPartChoice(DEFAULT_ATOMIC_PART_CHOICE);
    setAtomicFitMessage(null);
    const model = (atomicModels ?? []).find((item) => atomicModelKey(item) === atomicKey);
    if (!atomicKey || !model || selectedId == null || typeof svc?.fetchAtomicModelForVolume !== "function") {
      setAtomicLoading(false);
      return;
    }
    let cancelled = false;
    setAtomicLoading(true);
    svc.fetchAtomicModelForVolume(projectId, protocolId, outputName, selectedId, {
      protocolId: model.protocolId,
      outputName: model.outputName,
      itemId: model.itemId,
    })
      .then((data) => {
        if (!cancelled) setAtomicData(data);
      })
      .catch((error: any) => {
        if (!cancelled) setAtomicError(error?.message || "The atomic model could not be read");
      })
      .finally(() => {
        if (!cancelled) setAtomicLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [atomicKey, atomicModels, selectedId, svc, projectId, protocolId, outputName]);

  const handleAtomicMoveChange = useCallback((step: AtomicMoveStep) => {
    // A click without a drag moves nothing
    if (isIdentityAtomicMove(step.move)) return;
    setAtomicSteps((steps) => [...steps, step]);
    setAtomicFitMessage(null);
  }, []);

  const saveAtomicFit = useCallback(
    async (name: string) => {
      const model = (atomicModels ?? []).find((item) => atomicModelKey(item) === atomicKey);
      if (!model || selectedId == null || typeof svc?.saveAtomicModelFit !== "function") return;
      setAtomicFitSaving(true);
      setAtomicFitMessage(null);
      try {
        const saved = await svc.saveAtomicModelFit(
          projectId,
          protocolId,
          outputName,
          selectedId,
          { protocolId: model.protocolId, outputName: model.outputName, itemId: model.itemId },
          atomicFitRequest(atomicSteps, atomicData?.chains ?? []),
          name,
        );
        setAtomicFitMessage({
          text: `Saved as run #${saved.protocolId} (${saved.label}): the moved model will be its output when it finishes.`,
          error: false,
        });
      } catch (error: any) {
        setAtomicFitMessage({ text: error?.message || "The moved model could not be saved", error: true });
      } finally {
        setAtomicFitSaving(false);
      }
    },
    [atomicModels, atomicKey, selectedId, svc, projectId, protocolId, outputName, atomicSteps, atomicData],
  );

  const needsHistogram =
    active &&
    selectedId != null &&
    (
      showHistogram ||
      viewMode === "map3d" ||
      viewMode === "slices"
    );

  const sliceIntensityWindow = useMemo<[number, number] | null>(() => {
    const histogramMin = histogram
      ? histogramWeightedQuantile(
        histogram,
        SLICE_WINDOW_LOW_QUANTILE,
      )
      : null;

    const histogramMax = histogram
      ? histogramWeightedQuantile(
        histogram,
        SLICE_WINDOW_HIGH_QUANTILE,
      )
      : null;

    if (
      histogramMin != null &&
      histogramMax != null &&
      Number.isFinite(histogramMin) &&
      Number.isFinite(histogramMax) &&
      histogramMax > histogramMin
    ) {
      return [histogramMin, histogramMax];
    }

    const metadataMin = firstFiniteNumber(meta?.min);
    const metadataMax = firstFiniteNumber(meta?.max);

    if (
      metadataMin != null &&
      metadataMax != null &&
      metadataMax > metadataMin
    ) {
      return [metadataMin, metadataMax];
    }

    return null;
  }, [histogram, meta]);

  const lastLoadedRef = useRef<{
    volumeId: string | number | null;
    maxDim: number;
    method: "binning" | "stride" | "none";
    renderMode: RenderMode3d;
    surfaceLevel: number | null;
    surfaceDust: number;
    surfaceSmoothing: number;
  }>({
    volumeId: null,
    maxDim: 256,
    method: "stride",
    renderMode: "surface",
    surfaceLevel: null,
    surfaceDust: 400,
    surfaceSmoothing: 4,
  });

  const lastThrVolumeRef = useRef<string | number | null>(null);

  const [helpAnchor, setHelpAnchor] = useState<HTMLElement | null>(null);
  const [helpKey, setHelpKey] = useState<string | null>(null);

  const openHelp = (key: string) => (e: React.MouseEvent<HTMLElement>) => {
    setHelpKey(key);
    setHelpAnchor(e.currentTarget);
  };
  const closeHelp = () => {
    setHelpAnchor(null);
    setHelpKey(null);
  };

  const [autoRotate3d, setAutoRotate3d] = useState(false);
  const [expanded3d, setExpanded3d] = useState(false);
  const [reset3dViewKey, setReset3dViewKey] = useState(0);
  const [clipBounds3d, setClipBounds3d] = useState<VolumeClipBounds>(() => createFullVolumeClipBounds());
  const [draggingClip3d, setDraggingClip3d] = useState(false);
  useEffect(() => setDraggingClip3d(false), [selectedId]);
  const [slicePlanes3d, setSlicePlanes3d] = useState<VolumeSliceVisibility>({ x: false, y: false, z: false });
  const [slicePlaneOpacity3d, setSlicePlaneOpacity3d] = useState(0.05);
  const [cameraCommand3d, setCameraCommand3d] = useState<VolumeCameraCommand | null>(null);

  useEffect(() => {
    if (active) return;

    surfaceRequestSeqRef.current += 1;
    surfaceAbortRef.current?.abort();
    surfaceAbortRef.current = null;
    surfaceRequestKeyRef.current = "";
    setMapLoading(false);
    setSurfaceRefreshing(false);
    setAutoRotate3d(false);
  }, [active]);

  useEffect(() => {
    return () => {
      surfaceRequestSeqRef.current += 1;
      surfaceAbortRef.current?.abort();
      surfaceAbortRef.current = null;
      surfaceRequestKeyRef.current = "";

      volumeRequestSeqRef.current += 1;
      volumeAbortRef.current?.abort();
      volumeAbortRef.current = null;

      clearCachedEntries(sliceImageCacheRef.current);
    };
  }, []);

  // stopAutoRotateWhenLeaving3d
  useEffect(() => {
    if (viewMode !== "map3d") {
      setAutoRotate3d(false);
      setExpanded3d(false);
    }
  }, [viewMode]);

  useEffect(() => {
    if (!expanded3d) return;

    const restore3dLayout = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setExpanded3d(false);
    };

    window.addEventListener("keydown", restore3dLayout);
    return () => window.removeEventListener("keydown", restore3dLayout);
  }, [expanded3d]);

  useEffect(() => {
    const needsVolumeData =
      active &&
      (
        (viewMode === "map3d" && renderMode3d === "volume") ||
        (viewMode === "slices" && sliceOverlayEnabled)
      );

    if (needsVolumeData) return;

    volumeRequestSeqRef.current += 1;
    volumeAbortRef.current?.abort();
    volumeAbortRef.current = null;
  }, [
    active,
    viewMode,
    renderMode3d,
    sliceOverlayEnabled,
  ]);

  useEffect(() => {
    const needsSurfaceData = active && viewMode === "map3d" && usesSurfaceMesh3d;
    if (needsSurfaceData) return;

    surfaceRequestSeqRef.current += 1;
    surfaceAbortRef.current?.abort();
    surfaceAbortRef.current = null;
    surfaceRequestKeyRef.current = "";
    setSurfaceRefreshing(false);
    setMapLoading(false);
  }, [active, viewMode, usesSurfaceMesh3d]);

  const plotlyAnimHandleRef = useRef<number | null>(null);
  const plotlyAnimAngleRef = useRef(0);
  const [plotlyAnimTick, setPlotlyAnimTick] = useState(0);

  useEffect(() => {
    const shouldAnimatePlotly =
      viewMode === "map3d" &&
      autoRotate3d &&
      (gpuError || !mapData);

    if (!shouldAnimatePlotly) {
      if (plotlyAnimHandleRef.current != null) {
        window.clearInterval(plotlyAnimHandleRef.current);
        plotlyAnimHandleRef.current = null;
      }
      return;
    }

    if (plotlyAnimHandleRef.current != null) {
      window.clearInterval(plotlyAnimHandleRef.current);
    }

    plotlyAnimHandleRef.current = window.setInterval(() => {
      plotlyAnimAngleRef.current += 0.03;

      const prev = plotlyCameraRef.current ?? {};
      const prevEye = prev?.eye ?? { x: 1.6, y: 1.2, z: 1.4 };

      const r = Math.max(
        0.8,
        Math.sqrt((prevEye.x ?? 0) * (prevEye.x ?? 0) + (prevEye.y ?? 0) * (prevEye.y ?? 0)) || 1.8,
      );
      const z = Number.isFinite(prevEye.z) ? prevEye.z : 1.4;

      const a = plotlyAnimAngleRef.current;
      plotlyCameraRef.current = {
        ...prev,
        eye: {
          x: r * Math.cos(a),
          y: r * Math.sin(a),
          z,
        },
      };

      setPlotlyAnimTick((t) => (t + 1) % 1000000);
    }, 33);

    return () => {
      if (plotlyAnimHandleRef.current != null) {
        window.clearInterval(plotlyAnimHandleRef.current);
        plotlyAnimHandleRef.current = null;
      }
    };
  }, [viewMode, renderMode3d, autoRotate3d, gpuError, mapData]);

  useEffect(() => {
    surfaceAbortRef.current?.abort();
    surfaceRequestSeqRef.current += 1;
    surfaceRequestKeyRef.current = "";

    volumeRequestSeqRef.current += 1;
    volumeAbortRef.current?.abort();
    volumeAbortRef.current = null;

    setMapLoading(false);
    setSurfaceRefreshing(false);
    setSurfaceRefreshError(null);
    setMapError(null);
    setMapData(null);
    mapDataKeyRef.current = "";
    setSurfaceMesh(null);
    surfaceDataKeyRef.current = "";
    setSurfaceResolvedLevel(null);
    setSurfaceLevel3d(null);
    setSurfaceLevelRange(null);
    setGpuError(null);
    setClipBounds3d(createFullVolumeClipBounds());
    setCameraCommand3d(null);

    lastLoadedRef.current = {
      ...lastLoadedRef.current,
      volumeId: null,
    };
  }, [selectedId]);

  useEffect(() => {
    setRightTab("ctrl");
    setShowHistogram(false);
  }, [viewMode]);

  useEffect(() => {
    if (viewMode !== "slices" || sliceLayoutMode !== "triple") setFocusedOrthoAxis(null);
  }, [viewMode, sliceLayoutMode]);

  useEffect(() => {
    if (viewMode !== "slices" || sliceLayoutMode !== "triple") setMeasurementMode(false);
  }, [viewMode, sliceLayoutMode]);

  useEffect(() => {
    setFocusedOrthoAxis(null);
  }, [selectedId]);

  useEffect(() => {
    if (!focusedOrthoAxis) return;

    const restoreTripleView = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setFocusedOrthoAxis(null);
    };

    window.addEventListener("keydown", restoreTripleView);
    return () => window.removeEventListener("keydown", restoreTripleView);
  }, [focusedOrthoAxis]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoadingList(true);
        setListError(null);
        const items = await svc.listOutputVolumes(
          projectId,
          protocolId,
          outputName,
        );
        if (cancelled) return;
        const mapped: VolumeLite[] = (items || []).map((v: any, i: number) => ({
          id: v?.id ?? i,
          scipionItemId: v?.scipionItemId ?? null,
          label: v?.label ?? v?.name ?? `Volume ${v?.id ?? i}`,
          name: v?.name,
          tomoId: v?.tomoId ?? v?.tomogramId ?? null,
          tsId: v?.tsId ?? v?.tiltSeriesId ?? null,
        }));
        setVolumes(mapped);
        setSelectedId((prev) => {
          const exists = mapped.find(
            (m) => String(m.id) === String(prev ?? -999),
          );
          return exists ? (prev as any) : mapped[0]?.id ?? null;
        });
      } catch (e: any) {
        if (!cancelled) setListError(e?.message || "Failed to list volumes");
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, protocolId, outputName, svc]);

  useEffect(() => {
    if (selectedId == null) {
      setMeta(null);
      setMetaVolumeId(null);
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        setMetaLoading(true);
        setMetaError(null);

        const info = await svc.getVolumeInfo(
          projectId,
          protocolId,
          outputName,
          selectedId,
        );

        if (cancelled) return;

        setMeta(info || null);
        setMetaVolumeId(selectedId);
      } catch (e: any) {
        if (!cancelled) {
          setMetaError(e?.message || "Failed to fetch volume info");
          setMeta(null);
          setMetaVolumeId(null);
        }
      } finally {
        if (!cancelled) setMetaLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedId, projectId, protocolId, outputName, svc]);

  useEffect(() => {
    if (selectedVolumeId == null || visibleVolumes.length === 0) return;

    const match = visibleVolumes.find((v) => {
      return (
        String(v.id) === String(selectedVolumeId) ||
        String(v.tomoId) === String(selectedVolumeId) ||
        String(v.tsId) === String(selectedVolumeId) ||
        String(v.name) === String(selectedVolumeId) ||
        String(v.label) === String(selectedVolumeId)
      );
    });

    if (match && String(match.id) !== String(selectedId)) {
      setSelectedId(match.id);
    }
  }, [selectedVolumeId, visibleVolumes, selectedId]);

  useEffect(() => {
    if (loadingList) return;

    const selectedIsVisible = visibleVolumes.some(
      (volume) => String(volume.id) === String(selectedId),
    );

    if (!selectedIsVisible) setSelectedId(visibleVolumes[0]?.id ?? null);
  }, [loadingList, selectedId, visibleVolumes]);

  const selectedVolume = useMemo(
    () => volumes.find((volume) => String(volume.id) === String(selectedId)) ?? null,
    [volumes, selectedId],
  );

  useEffect(() => {
    onSelectedVolumeChange?.(selectedVolume);
  }, [onSelectedVolumeChange, selectedVolume]);

  useEffect(() => {
    handledNextUnreviewedRequest.current = nextUnreviewedRequest;
  }, [projectId, protocolId, outputName]);

  useEffect(() => {
    if (
      handledNextUnreviewedRequest.current === nextUnreviewedRequest ||
      volumes.length === 0
    ) {
      return;
    }

    handledNextUnreviewedRequest.current = nextUnreviewedRequest;
    const selectedIndex = volumes.findIndex(
      (volume) => String(volume.id) === String(selectedId),
    );

    for (let offset = 1; offset <= volumes.length; offset += 1) {
      const candidateIndex = (Math.max(-1, selectedIndex) + offset) % volumes.length;
      const candidate = volumes[candidateIndex];
      const scipionItemId = candidate.scipionItemId;

      if (scipionItemId != null && !reviewedIdSet.has(String(scipionItemId))) {
        setSelectedId(candidate.id);
        onVolumeSelect?.(candidate);
        return;
      }
    }
  }, [nextUnreviewedRequest, onVolumeSelect, reviewedIdSet, selectedId, volumes]);

  useEffect(() => {
    if (!needsHistogram || selectedId == null) {
      setHistogram(null);
      setHistError(null);
      setHistLoading(false);
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        setHistLoading(true);
        setHistError(null);

        const h = await svc.getVolumeHistogram(
          projectId,
          protocolId,
          outputName,
          selectedId,
        );
        if (cancelled) return;

        const raw: any = h ?? {};
        const binEdges: number[] =
          raw.binEdges ?? raw.bin_edges ?? raw.bins ?? [];
        const counts: number[] = raw.counts ?? raw.values ?? [];

        setHistogram({ binEdges, counts });
      } catch (e: any) {
        if (!cancelled) {
          setHistError(e?.message || "Failed to load histogram");
          setHistogram(null);
        }
      } finally {
        if (!cancelled) setHistLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [needsHistogram, selectedId, projectId, protocolId, outputName, svc]);

  const dims = useMemo(() => getDimsZYXtoXYZ(meta), [meta]);
  const voxelScale = useMemo(() => getVoxelScale(meta), [meta]);
  const meshLengthScale = useMemo(
    () => surfaceMesh
      ? { unitLength: meshUnitLength(surfaceMesh, voxelScale.x), unit: voxelScale.unit }
      : undefined,
    [surfaceMesh, voxelScale],
  );

  const selectedMetaReady =
    selectedId != null &&
    meta != null &&
    metaVolumeId != null &&
    String(metaVolumeId) === String(selectedId);

  const volumeSwitching =
    selectedId != null && !metaError && (metaLoading || !selectedMetaReady);

  const maxSlice = Math.max(0, dims[axis] - 1);
  const maxSliceZ = Math.max(0, dims.z - 1);
  const maxSliceY = Math.max(0, dims.y - 1);
  const maxSliceX = Math.max(0, dims.x - 1);

  const clippingActive3d = useMemo(() => {
    return (["x", "y", "z"] as VolumeAxis[]).some((clipAxis) => {
      const [min, max] = clipBounds3d[clipAxis];
      return min > 0.0001 || max < 0.9999;
    });
  }, [clipBounds3d]);

  const clippedVolumePercent3d = useMemo(() => {
    const xSpan = Math.max(0, clipBounds3d.x[1] - clipBounds3d.x[0]);
    const ySpan = Math.max(0, clipBounds3d.y[1] - clipBounds3d.y[0]);
    const zSpan = Math.max(0, clipBounds3d.z[1] - clipBounds3d.z[0]);
    return Math.round(xSpan * ySpan * zSpan * 100);
  }, [clipBounds3d]);

  const updateClipBounds3d = useCallback((clipAxis: VolumeAxis, range: [number, number]) => {
    const first = clampNormalized(range[0]);
    const second = clampNormalized(range[1]);
    setClipBounds3d((current) => ({
      ...current,
      [clipAxis]: first <= second ? [first, second] : [second, first],
    }));
  }, []);

  const applyCameraPreset3d = useCallback((preset: VolumeCameraPreset) => {
    setAutoRotate3d(false);
    setCameraCommand3d((current) => ({ preset, key: (current?.key ?? 0) + 1 }));
  }, []);

  const updateOrthoPosition = useCallback((position: OrthoPosition) => {
    setDraggingSlice("crosshair");
    if (position.x != null) setSliceIndexX(clampInt(Math.round(position.x), 0, maxSliceX));
    if (position.y != null) setSliceIndexY(clampInt(Math.round(position.y), 0, maxSliceY));
    if (position.z != null) setSliceIndexZ(clampInt(Math.round(position.z), 0, maxSliceZ));
  }, [maxSliceX, maxSliceY, maxSliceZ]);

  const finishOrthoNavigation = useCallback(() => {
    setDraggingSlice((current) => current === "crosshair" ? null : current);
  }, []);

  const stepOrthoSlice = useCallback((sliceAxis: "x" | "y" | "z", delta: number) => {
    if (sliceAxis === "x") setSliceIndexX((current) => clampInt(current + delta, 0, maxSliceX));
    if (sliceAxis === "y") setSliceIndexY((current) => clampInt(current + delta, 0, maxSliceY));
    if (sliceAxis === "z") setSliceIndexZ((current) => clampInt(current + delta, 0, maxSliceZ));
  }, [maxSliceX, maxSliceY, maxSliceZ]);

  useEffect(() => {
    if (!selectedMetaReady) return;

    const mid = Math.max(0, Math.floor(maxSlice / 2));
    setSliceIndex(mid);
  }, [selectedMetaReady, axis, maxSlice]);

  useEffect(() => {
    if (!selectedMetaReady) return;

    setSliceIndexZ(Math.max(0, Math.floor(maxSliceZ / 2)));
    setSliceIndexY(Math.max(0, Math.floor(maxSliceY / 2)));
    setSliceIndexX(Math.max(0, Math.floor(maxSliceX / 2)));
  }, [selectedMetaReady, maxSliceZ, maxSliceY, maxSliceX]);

  const readySlices = selectedId != null && selectedMetaReady && dims[axis] > 0;
  const readyTripleSlices =
    selectedId != null && selectedMetaReady && dims.x > 0 && dims.y > 0 && dims.z > 0;

  // No intensity window: the server smooths the slices and picks one window for the
  // whole volume itself (the histogram one is of the unsmoothed values).
  const buildSliceFetchOptions = useCallback(
    (isDragging: boolean) => ({
      thumb: isDragging
        ? SLICE_DRAG_PREVIEW_MAX_SIDE
        : SLICE_PREVIEW_MAX_SIDE,
      format: SLICE_PREVIEW_FORMAT,
      fast: true,
      quality: isDragging
        ? SLICE_DRAG_PREVIEW_QUALITY
        : SLICE_PREVIEW_QUALITY,
    }),
    [],
  );

  const singleSliceFetchOptions = useMemo(
    () => buildSliceFetchOptions(draggingSlice === "single"),
    [buildSliceFetchOptions, draggingSlice],
  );

  const zSliceFetchOptions = useMemo(
    () => buildSliceFetchOptions(draggingSlice === "z"),
    [buildSliceFetchOptions, draggingSlice],
  );

  const ySliceFetchOptions = useMemo(
    () => buildSliceFetchOptions(draggingSlice === "y"),
    [buildSliceFetchOptions, draggingSlice],
  );

  const xSliceFetchOptions = useMemo(
    () => buildSliceFetchOptions(draggingSlice === "x"),
    [buildSliceFetchOptions, draggingSlice],
  );

  const canShowExternalViewers = Boolean(
    selectedId != null &&
    meta != null &&
    !metaLoading &&
    !metaError &&
    String(metaVolumeId) === String(selectedId) &&
    readyTripleSlices,
  );

  useEffect(() => {
    if (viewMode === "slices" && (readySlices || readyTripleSlices)) {
      bumpSliceReload();
    }
  }, [viewMode, readySlices, readyTripleSlices, bumpSliceReload]);

  useEffect(() => {
    setZoomMul(1);
    setPan2d({ x: 0, y: 0 });
  }, [selectedId, axis]);

  const singleSlice = useVolumeSliceImage({
    enabled: active && viewMode === "slices" && sliceLayoutMode === "single" && readySlices,
    svc,
    projectId,
    protocolId,
    outputName,
    volumeId: selectedId,
    axis,
    maxSlice,
    colormap,
    sliceIndex: effectiveSliceIndex,
    requestOptions: singleSliceFetchOptions,
    cacheRef: sliceImageCacheRef,
  });

  const frontUrl = singleSlice.url;
  const imgError = singleSlice.error;

  const zSlice = useVolumeSliceImage({
    enabled: active && viewMode === "slices" && sliceLayoutMode === "triple" && readyTripleSlices && (!focusedOrthoAxis || focusedOrthoAxis === "z"),
    svc,
    projectId,
    protocolId,
    outputName,
    volumeId: selectedId,
    axis: "z",
    sliceIndex: effectiveSliceIndexZ,
    maxSlice: maxSliceZ,
    colormap,
    reloadKey: sliceReloadNonce,
    requestOptions: zSliceFetchOptions,
    cacheRef: sliceImageCacheRef,
  });

  const ySlice = useVolumeSliceImage({
    enabled: active && viewMode === "slices" && sliceLayoutMode === "triple" && readyTripleSlices && (!focusedOrthoAxis || focusedOrthoAxis === "y"),
    svc,
    projectId,
    protocolId,
    outputName,
    volumeId: selectedId,
    axis: "y",
    sliceIndex: effectiveSliceIndexY,
    maxSlice: maxSliceY,
    colormap,
    reloadKey: sliceReloadNonce,
    requestOptions: ySliceFetchOptions,
    cacheRef: sliceImageCacheRef,
  });

  const xSlice = useVolumeSliceImage({
    enabled: active && viewMode === "slices" && sliceLayoutMode === "triple" && readyTripleSlices && (!focusedOrthoAxis || focusedOrthoAxis === "x"),
    svc,
    projectId,
    protocolId,
    outputName,
    volumeId: selectedId,
    axis: "x",
    sliceIndex: effectiveSliceIndexX,
    maxSlice: maxSliceX,
    colormap,
    reloadKey: sliceReloadNonce,
    requestOptions: xSliceFetchOptions,
    cacheRef: sliceImageCacheRef,
  });

  const clippingSlices = useClippingSliceImages({
    enabled: active && viewMode === "map3d" && usesSurfaceMesh3d && selectedMetaReady && !draggingClip3d && slicePlaneOpacity3d > 0.001,
    projectId, protocolId, outputName, volumeId: selectedId, dims, bounds: clipBounds3d, visibility: slicePlanes3d,
    colormap: colormap3d, windowMin: sliceIntensityWindow?.[0], windowMax: sliceIntensityWindow?.[1], sourceVersion: meta,
  });

  const visibleTripleSlices = focusedOrthoAxis === "z" ? [zSlice] : focusedOrthoAxis === "y" ? [ySlice] : focusedOrthoAxis === "x" ? [xSlice] : [zSlice, ySlice, xSlice];

  const sliceImagesLoading =
    viewMode === "slices" &&
    !volumeSwitching &&
    (
      (sliceLayoutMode === "single" && singleSlice.loading && !singleSlice.url) ||
      (sliceLayoutMode === "triple" && visibleTripleSlices.some((slice) => slice.loading && !slice.url))
    );

  const waitingFor3dData =
    viewMode === "map3d" &&
    selectedId != null &&
    !mapError &&
    !gpuError &&
    (
      (usesSurfaceMesh3d && !surfaceMesh) ||
      (!usesSurfaceMesh3d && !mapData)
    );

  const showViewerLoading =
    volumeSwitching ||
    sliceImagesLoading ||
    mapLoading ||
    waitingFor3dData;

  const hasVisibleSliceContent =
    viewMode === "slices" &&
    (
      (sliceLayoutMode === "single" && !!singleSlice.url) ||
      (sliceLayoutMode === "triple" && visibleTripleSlices.some((slice) => !!slice.url))
    );

  // After choosing another volume, the slices shown still belong to the previous one until the new ones arrive
  const showsPreviousVolume =
    hasVisibleSliceContent &&
    selectedId != null &&
    (
      sliceLayoutMode === "single"
        ? singleSlice.urlVolumeId != null && String(singleSlice.urlVolumeId) !== String(selectedId)
        : visibleTripleSlices.some((slice) => !!slice.url && slice.urlVolumeId != null && String(slice.urlVolumeId) !== String(selectedId))
    );

  // While something is on screen, it stays there (no blink to a loading page and back): a small note says the next
  // one is coming, only when it takes long enough to be noticed
  const switchingInPlace = hasVisibleSliceContent && (showViewerLoading || showsPreviousVolume);
  const [switchingNoteVisible, setSwitchingNoteVisible] = useState(false);

  useEffect(() => {
    if (!switchingInPlace) {
      setSwitchingNoteVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setSwitchingNoteVisible(true), 250);
    return () => window.clearTimeout(timer);
  }, [switchingInPlace]);

  const viewerLoadingVisible = showViewerLoading && !hasVisibleSliceContent;

  const metadataSurfaceLevelRange = useMemo<[number, number] | null>(() => {

    const meshMin = firstFiniteNumber(surfaceMesh?.rangeMin);
    const meshMax = firstFiniteNumber(surfaceMesh?.rangeMax);

    if (meshMin != null && meshMax != null && meshMax > meshMin) {
      return [meshMin, meshMax];
    }

    const min = firstFiniteNumber(
      meta?.min,
      meta?.minimum,
      meta?.rangeMin,
      meta?.dataMin,
      meta?.valueMin,
    );

    const max = firstFiniteNumber(
      meta?.max,
      meta?.maximum,
      meta?.rangeMax,
      meta?.dataMax,
      meta?.valueMax,
    );

    if (min != null && max != null && max > min) {
      return [min, max];
    }

    return null;
  }, [surfaceMesh, meta]);



  useEffect(() => {
    if (metadataSurfaceLevelRange) {
      setSurfaceLevelRange(metadataSurfaceLevelRange);
    }
  }, [metadataSurfaceLevelRange]);

  const buildFallbackSurfaceLevelRange = useCallback((level: number): [number, number] => {
    const width = Math.max(Math.abs(level) * 4, 0.02);
    return [level - width, level + width];
  }, []);

  const buildVolumeDataKey = useCallback(() => [String(selectedId), maxDim3d, method3d].join("|"), [selectedId, maxDim3d, method3d]);

  const buildSurfaceDataKey = useCallback((level: number | null, dust: number, smoothing: number) => {
    const normalizedLevel = level != null && Number.isFinite(level) ? level : "auto";
    return [String(selectedId), maxDim3d, method3d, normalizedLevel, dust, smoothing, colorByKey].join("|");
  }, [selectedId, maxDim3d, method3d, colorByKey]);

  const cancelSurfaceRefresh = useCallback(() => {
    surfaceRequestSeqRef.current += 1;
    surfaceAbortRef.current?.abort();
    surfaceAbortRef.current = null;
    surfaceRequestKeyRef.current = "";
    setSurfaceRefreshing(false);
    setMapLoading(false);
    setSurfaceRefreshError("Surface update cancelled. Keeping the previous surface.");
  }, []);

  const reloadSurfaceMesh = useCallback(
    async (
      level: number | null,
      opts: {
        force?: boolean;
        silent?: boolean;
        minComponentTriangles?: number;
        smoothingIterations?: number;
      } = {},
    ) => {
      if (!active || selectedId == null) return;

      const silent = opts.silent === true;

      const effectiveSurfaceDust =
        opts.minComponentTriangles ??
        surfaceDust3d;

      const effectiveSurfaceSmoothing =
        opts.smoothingIterations ??
        surfaceSmoothing3d;

      const requestKey = buildSurfaceDataKey(level, effectiveSurfaceDust, effectiveSurfaceSmoothing);

      if (!opts.force && surfaceRequestKeyRef.current === requestKey) return;

      surfaceAbortRef.current?.abort();

      const controller = new AbortController();
      surfaceAbortRef.current = controller;
      surfaceRequestKeyRef.current = requestKey;

      const requestSeq = surfaceRequestSeqRef.current + 1;
      surfaceRequestSeqRef.current = requestSeq;

      if (silent) {
        setSurfaceRefreshing(true);
      } else {
        setMapLoading(true);
      }

      setSurfaceRefreshError(null);
      setMapError(null);
      setGpuError(null);

      const requestLevel = clampIsoLevelToOpenRange(level, surfaceLevelRange);

      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        if (surfaceRequestSeqRef.current !== requestSeq) return;

        timedOut = true;
        surfaceRequestSeqRef.current += 1;
        controller.abort();

        if (surfaceAbortRef.current === controller) {
          surfaceAbortRef.current = null;
          surfaceRequestKeyRef.current = "";
        }

        if (silent) {
          setSurfaceRefreshing(false);
          setSurfaceRefreshError("Surface update timed out. Keeping the previous surface.");
        } else {
          setMapLoading(false);
          setMapError("Surface loading timed out. Try a lower maxDim or binning.");
        }
      }, SURFACE_REQUEST_TIMEOUT_MS);

      try {
        const mesh = await svc.getVolumeSurfaceMesh(
          projectId,
          protocolId,
          outputName,
          selectedId,
          {
            level: requestLevel,
            maxDim: maxDim3d,
            method: method3d,
            maxTriangles: SURFACE_MAX_TRIANGLES,
            minComponentTriangles: effectiveSurfaceDust,
            smoothingIterations: effectiveSurfaceSmoothing,
            colorBy: resolutionColorBy,
            signal: controller.signal,
          },
        );

        if (
          controller.signal.aborted ||
          surfaceRequestSeqRef.current !== requestSeq
        ) {
          return;
        }

        const resolvedLevel = Number.isFinite(mesh?.level) ? Number(mesh.level) : null;

        setSurfaceMesh(mesh);
        surfaceDataKeyRef.current = buildSurfaceDataKey(level, effectiveSurfaceDust, effectiveSurfaceSmoothing);
        setSurfaceResolvedLevel(resolvedLevel);
        setSurfaceRefreshError(null);

        if (metadataSurfaceLevelRange) {
          setSurfaceLevelRange(metadataSurfaceLevelRange);
        } else if (resolvedLevel != null) {
          setSurfaceLevelRange((prev) => {
            if (prev && resolvedLevel >= prev[0] && resolvedLevel <= prev[1]) {
              return prev;
            }

            return buildFallbackSurfaceLevelRange(resolvedLevel);
          });
        }

        lastLoadedRef.current = {
          volumeId: selectedId,
          maxDim: maxDim3d,
          method: method3d,
          renderMode: renderMode3d,
          surfaceLevel: requestLevel,
          surfaceDust: effectiveSurfaceDust,
          surfaceSmoothing: effectiveSurfaceSmoothing,
        };
      } catch (e: any) {
        if (surfaceRequestSeqRef.current !== requestSeq) return;

        if (controller.signal.aborted || e?.name === "AbortError") {
          if (!timedOut) return;
        }

        const message = e?.message || "Failed to load surface mesh";

        if (silent) {
          setSurfaceRefreshError(message);
        } else {
          setMapError(message);
          setSurfaceMesh(null);
          setSurfaceResolvedLevel(null);
        }
      } finally {
        window.clearTimeout(timeoutId);

        if (surfaceAbortRef.current === controller) {
          surfaceAbortRef.current = null;
          surfaceRequestKeyRef.current = "";
        }

        if (surfaceRequestSeqRef.current === requestSeq) {
          if (silent) {
            setSurfaceRefreshing(false);
          } else {
            setMapLoading(false);
          }
        }
      }
    },
    [
      active,
      selectedId,
      svc,
      projectId,
      protocolId,
      outputName,
      maxDim3d,
      method3d,
      renderMode3d,
      metadataSurfaceLevelRange,
      buildFallbackSurfaceLevelRange,
      buildSurfaceDataKey,
      surfaceLevelRange,
      surfaceDust3d,
      surfaceSmoothing3d,
      resolutionColorBy,
    ],
  );

  // A new map to color by (or none) needs the surface again, with its values
  const lastColorByKeyRef = useRef(colorByKey);
  useEffect(() => {
    if (lastColorByKeyRef.current === colorByKey) return;
    lastColorByKeyRef.current = colorByKey;
    setResolutionLimits(null);
    if (!active || viewMode !== "map3d" || !usesSurfaceMesh3d || !surfaceMesh) return;
    void reloadSurfaceMesh(surfaceLevel3d, { silent: true });
  }, [colorByKey, active, viewMode, usesSurfaceMesh3d, surfaceMesh, surfaceLevel3d, reloadSurfaceMesh]);

  const fetchVolumeData = useCallback(async () => {
    if (!active || selectedId == null) return null;

    volumeAbortRef.current?.abort();

    const controller = new AbortController();
    const requestSeq = volumeRequestSeqRef.current + 1;

    volumeRequestSeqRef.current = requestSeq;
    volumeAbortRef.current = controller;

    try {
      const raw = await svc.getVolumeData3d(
        projectId,
        protocolId,
        outputName,
        selectedId,
        {
          maxDim: maxDim3d,
          method: method3d,
          signal: controller.signal,
        },
      );

      if (
        controller.signal.aborted ||
        volumeRequestSeqRef.current !== requestSeq
      ) {
        return null;
      }

      const parsed = normalize3dPayload(raw);

      if (
        !parsed.values.length ||
        !parsed.dims.x ||
        !parsed.dims.y ||
        !parsed.dims.z
      ) {
        throw new Error("3D volume data is empty.");
      }

      setMapData(parsed);

      mapDataKeyRef.current = buildVolumeDataKey();

      return parsed;
    } finally {
      if (volumeAbortRef.current === controller) {
        volumeAbortRef.current = null;
      }
    }
  }, [
    active,
    selectedId,
    svc,
    projectId,
    protocolId,
    outputName,
    maxDim3d,
    method3d,
    buildVolumeDataKey,
  ]);

  const load3d = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    if (!active || selectedId == null) return;

    if (usesSurfaceMesh3d) {
      const expectedKey = buildSurfaceDataKey(surfaceLevel3d, surfaceDust3d, surfaceSmoothing3d);
      if (!force && surfaceRequestKeyRef.current === expectedKey) return;
      if (!force && surfaceMesh && surfaceDataKeyRef.current === expectedKey) {
        setMapError(null);
        setGpuError(null);
        lastLoadedRef.current = { volumeId: selectedId, maxDim: maxDim3d, method: method3d, renderMode: renderMode3d, surfaceLevel: surfaceLevel3d, surfaceDust: surfaceDust3d, surfaceSmoothing: surfaceSmoothing3d };
        return;
      }
    } else if (!force && mapData && mapDataKeyRef.current === buildVolumeDataKey()) {
      setMapError(null);
      setGpuError(null);
      lastLoadedRef.current = { volumeId: selectedId, maxDim: maxDim3d, method: method3d, renderMode: renderMode3d, surfaceLevel: surfaceLevel3d, surfaceDust: surfaceDust3d, surfaceSmoothing: surfaceSmoothing3d };
      return;
    }

    setMapLoading(true);
    setMapError(null);
    setGpuError(null);

    try {
      if (usesSurfaceMesh3d) {
        await reloadSurfaceMesh(surfaceLevel3d, { force, silent: false });
        return;
      }

      const data = await fetchVolumeData();
      if (!data) return;

      lastLoadedRef.current = {
        volumeId: selectedId,
        maxDim: maxDim3d,
        method: method3d,
        renderMode: renderMode3d,
        surfaceLevel: surfaceLevel3d,
        surfaceDust: surfaceDust3d,
        surfaceSmoothing: surfaceSmoothing3d,
      };
    } catch (e: any) {
      if (e?.name === "AbortError") {
        return;
      }
      setMapError(e?.message || "Failed to load 3D data");
      if (usesSurfaceMesh3d) {
        setSurfaceMesh(null);
        surfaceDataKeyRef.current = "";
        setSurfaceResolvedLevel(null);
      } else {
        setMapData(null);
        mapDataKeyRef.current = "";
      }
    } finally {
      setMapLoading(false);
    }
  }, [
    active,
    selectedId,
    svc,
    projectId,
    protocolId,
    outputName,
    maxDim3d,
    method3d,
    renderMode3d,
    surfaceLevel3d,
    usesSurfaceMesh3d,
    surfaceMesh,
    mapData,
    buildSurfaceDataKey,
    buildVolumeDataKey,
    reloadSurfaceMesh,
    fetchVolumeData,
    surfaceDust3d,
    surfaceSmoothing3d
  ]);

  useEffect(() => {
    if (!active) return;
    if (viewMode !== "map3d") return;
    if (selectedId == null) return;

    const last = lastLoadedRef.current;
    const changedDataKind = (last.renderMode === "volume") !== (renderMode3d === "volume");
    if (last.volumeId !== selectedId || changedDataKind) void load3d();
    else lastLoadedRef.current = { ...last, renderMode: renderMode3d };
  }, [active, viewMode, selectedId, renderMode3d, load3d]);

  useEffect(() => {
    if (
      !active ||
      viewMode !== "slices" ||
      !sliceOverlayEnabled ||
      selectedId == null
    ) {
      return;
    }

    const expectedKey = buildVolumeDataKey();

    if (
      mapData &&
      mapDataKeyRef.current === expectedKey
    ) {
      return;
    }

    void fetchVolumeData().catch((error) => {
      setMapError(
        error?.message ||
        "Failed to load volumetric overlay data.",
      );
    });
  }, [
    active,
    viewMode,
    sliceOverlayEnabled,
    selectedId,
    maxDim3d,
    method3d,
    mapData,
    buildVolumeDataKey,
    fetchVolumeData,
  ]);

  const dataDirty = useMemo(() => {
    if (viewMode !== "map3d" || selectedId == null) return false;

    if (usesSurfaceMesh3d) {
      return !surfaceMesh || surfaceDataKeyRef.current !== buildSurfaceDataKey(surfaceLevel3d, surfaceDust3d, surfaceSmoothing3d);
    }

    return !mapData || mapDataKeyRef.current !== buildVolumeDataKey();
  }, [
    viewMode,
    selectedId,
    usesSurfaceMesh3d,
    surfaceMesh,
    mapData,
    surfaceLevel3d,
    surfaceDust3d,
    surfaceSmoothing3d,
    buildSurfaceDataKey,
    buildVolumeDataKey,
  ]);

  const stats3d = useMemo(() => {
    if (!mapData?.values?.length) return null;

    const payloadMin = firstFiniteNumber(mapData.min);
    const payloadMax = firstFiniteNumber(mapData.max);

    if (
      payloadMin != null &&
      payloadMax != null &&
      payloadMax > payloadMin
    ) {
      return {
        min: payloadMin,
        max: payloadMax,
      };
    }

    let min = Infinity;
    let max = -Infinity;

    for (const value of mapData.values) {
      if (!Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }

    return Number.isFinite(min) &&
      Number.isFinite(max) &&
      max > min
      ? { min, max }
      : null;
  }, [mapData]);

  useEffect(() => {
    if (
      !histogram ||
      selectedId == null ||
      lastThrVolumeRef.current === selectedId
    ) {
      return;
    }

    const low =
      histogramWeightedQuantile(histogram, 0.55);

    const high =
      histogramWeightedQuantile(histogram, 0.98);

    if (low != null && high != null && high > low) {
      setThrPct([55, 98]);
      setThrAbs([low, high]);
      lastThrVolumeRef.current = selectedId;
    }
  }, [histogram, selectedId]);

  const thrPctAbs = useMemo(() => {
    if (histogram) {
      const low = histogramWeightedQuantile(
        histogram,
        thrPct[0] / 100,
      );

      const high = histogramWeightedQuantile(
        histogram,
        thrPct[1] / 100,
      );

      if (
        low != null &&
        high != null &&
        high > low
      ) {
        return [low, high] as [number, number];
      }
    }

    if (!stats3d) return null;

    const span = stats3d.max - stats3d.min;

    return [
      stats3d.min + span * (thrPct[0] / 100),
      stats3d.min + span * (thrPct[1] / 100),
    ] as [number, number];
  }, [histogram, thrPct, stats3d]);

  const isoRange3d = useMemo(() => {
    if (!stats3d) return null;
    if (thrMode === "percentile") return thrPctAbs;
    const lo = Math.min(thrAbs[0], thrAbs[1]);
    const hi = Math.max(thrAbs[0], thrAbs[1]);
    return [lo, hi] as [number, number];
  }, [thrMode, thrPctAbs, thrAbs, stats3d]);

  const plotlyCameraRef = useRef<any>(null);
  const handleRelayout = useCallback((ev: any) => {
    const cam = ev?.["scene.camera"] ?? ev?.scene?.camera;
    if (cam) plotlyCameraRef.current = cam;
  }, []);

  const viewerRef = useRef<HTMLDivElement | null>(null);
  const [naturalW, setNaturalW] = useState<number | null>(null);
  const [naturalH, setNaturalH] = useState<number | null>(null);
  const [zoomMul, setZoomMul] = useState(1);
  const MIN_MUL = 0.25;
  const MAX_MUL = 4;

  const { width: vw, height: vh } = useElementSize(viewerRef);

  const fitScale = useMemo(() => {
    if (!naturalW || !naturalH || !vw || !vh) return 1;
    const sx = vw / naturalW;
    const sy = vh / naturalH;
    return Math.min(sx, sy);
  }, [naturalW, naturalH, vw, vh]);

  const renderScale = useMemo(() => fitScale * zoomMul, [fitScale, zoomMul]);

  const applyZoom = (mul: number) =>
    setZoomMul(() => Math.min(MAX_MUL, Math.max(MIN_MUL, mul)));
  const stepZoom = (factor: number) => applyZoom(zoomMul * factor);
  const fitZoom = () => {
    applyZoom(1);
    setPan2d({ x: 0, y: 0 });
  };

  useEffect(() => {
    const el = viewerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (
        viewMode !== "slices" ||
        sliceLayoutMode !== "single" ||
        !frontUrl
      ) {
        return;
      }
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      stepZoom(factor);
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [viewMode, sliceLayoutMode, frontUrl, zoomMul]);

  useEffect(() => {
    const el = viewerRef.current;
    if (!el) return;

    let panning = false;
    let lastX = 0;
    let lastY = 0;

    const onPointerDown = (e: PointerEvent) => {
      if (
        viewMode !== "slices" ||
        sliceLayoutMode !== "single" ||
        !frontUrl
      ) {
        return;
      }
      const isMiddle = e.button === 1;
      if (!e.ctrlKey && !isMiddle) return;

      panning = true;
      lastX = e.clientX;
      lastY = e.clientY;
      (el as any).setPointerCapture?.(e.pointerId);
      el.style.cursor = "grabbing";
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!panning) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      setPan2d((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!panning) return;
      panning = false;
      (el as any).releasePointerCapture?.(e.pointerId);
      el.style.cursor = "default";
    };

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    el.addEventListener("pointerleave", onPointerUp);

    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
      el.removeEventListener("pointerleave", onPointerUp);
    };
  }, [viewMode, sliceLayoutMode, frontUrl]);

  const handleMeshError = useCallback((msg: string) => {
    setGpuError(msg);
  }, []);

  // The browser can take the 3D view's graphics context away (many 3D views open, or the graphics card reset):
  // the view is built again. If it keeps happening, the card is in trouble and the view says so.
  const [view3dGeneration, setView3dGeneration] = useState(0);
  const contextLossTimesRef = useRef<number[]>([]);
  const handle3dContextLost = useCallback(() => {
    const now = Date.now();
    const recent = contextLossTimesRef.current.filter((time) => now - time < 60_000);
    recent.push(now);
    contextLossTimesRef.current = recent;
    if (recent.length > 3) {
      setGpuError("The 3D view keeps losing the graphics card. Close other 3D views or reload the page.");
      return;
    }
    window.setTimeout(() => setView3dGeneration((generation) => generation + 1), 250);
  }, []);

  const panelBasis = 280;

  const histogramLevelRange = useMemo<[number, number] | null>(() => {
    const range = getHistogramDisplayRange(histogram, 0.005, 0.995);
    if (range) return range;

    const edges = histogram?.binEdges ?? [];
    if (edges.length < 2) return null;

    const min = firstFiniteNumber(edges[0]);
    const max = firstFiniteNumber(edges[edges.length - 1]);

    if (min != null && max != null && max > min) {
      return [min, max];
    }

    return null;
  }, [histogram]);

  const histogramPlotData = useMemo(() => {
    if (!histogram?.binEdges?.length || !histogram?.counts?.length) {
      return null;
    }

    const x: number[] = [];
    const y: number[] = [];
    const width: number[] = [];
    const [displayMin, displayMax] = histogramLevelRange ?? [-Infinity, Infinity];
    const binCount = Math.min(histogram.counts.length, histogram.binEdges.length - 1);

    for (let i = 0; i < binCount; i += 1) {
      const left = Number(histogram.binEdges[i]);
      const right = Number(histogram.binEdges[i + 1]);
      const count = Number(histogram.counts[i]);

      if (!Number.isFinite(left) || !Number.isFinite(right) || right <= left) continue;

      const center = 0.5 * (left + right);
      if (center < displayMin || center > displayMax) continue;

      x.push(center);
      y.push(Number.isFinite(count) && count > 0 ? count : 0);
      width.push(right - left);
    }

    return x.length > 0 ? { x, y, width } : null;
  }, [histogram, histogramLevelRange]);


  const fitAtomicToMap = useCallback(async () => {
    const model = (atomicModels ?? []).find((item) => atomicModelKey(item) === atomicKey);
    if (!model || !atomicData || !atomicMovePart || selectedId == null || typeof svc?.fitAtomicModelToMap !== "function") return;
    const part = atomicMovePart;
    setAtomicMapFitting(true);
    setAtomicFitMessage(null);
    try {
      const fit = await svc.fitAtomicModelToMap(
        projectId,
        protocolId,
        outputName,
        selectedId,
        { protocolId: model.protocolId, outputName: model.outputName, itemId: model.itemId },
        atomicFitRequest(atomicSteps, atomicData.chains).steps ?? [],
        atomicPartRef(part, atomicData.chains),
        surfaceLevel3d ?? surfaceMesh?.level ?? null,
      );
      const move = { rotation: fit.rotation, translation: fit.translation };
      if (isIdentityAtomicMove(move) || fit.after.density <= fit.before.density) {
        setAtomicFitMessage({ text: "Fit to map: it already sits where the density is highest nearby.", error: false });
        return;
      }
      setAtomicSteps((steps) => [...steps, { part, move }]);
      const inside = fit.before.inside != null && fit.after.inside != null
        ? `; atoms inside the surface ${Math.round(fit.before.inside * 100)}% → ${Math.round(fit.after.inside * 100)}%`
        : "";
      setAtomicFitMessage({
        text: `Fit to map: turned ${fit.angle.toFixed(1)}° and shifted ${fit.shiftAngstrom.toFixed(1)} Å` +
          `${inside}; average density at the atoms ${fit.before.density.toPrecision(3)} → ${fit.after.density.toPrecision(3)}. Undo takes it back.`,
        error: false,
      });
    } catch (error: any) {
      setAtomicFitMessage({ text: error?.message || "The model could not be fitted into the map", error: true });
    } finally {
      setAtomicMapFitting(false);
    }
  }, [atomicModels, atomicKey, atomicData, atomicMovePart, selectedId, svc, projectId, protocolId, outputName, atomicSteps, surfaceLevel3d, surfaceMesh?.level]);

  const surfaceLevelValue = useMemo(() => {
    return (
      surfaceLevel3d ??
      surfaceResolvedLevel ??
      surfaceMesh?.level ??
      isoRange3d?.[1] ??
      (surfaceLevelRange
        ? surfaceLevelRange[0] +
        0.75 *
        (surfaceLevelRange[1] - surfaceLevelRange[0])
        : 0)
    );
  }, [
    surfaceLevel3d,
    surfaceResolvedLevel,
    surfaceMesh,
    isoRange3d,
    surfaceLevelRange,
  ]);

  const liveGridMaxDim = Math.min(maxDim3d, LIVE_SURFACE_MAX_DIM);

  // The reduced map belongs to one volume: drop it when the volume changes.
  useEffect(() => {
    setLiveGrid(null);
    setLiveGridWanted(false);
    setSurfacePreviewLevel(null);
    setSurfacePreviewCommitted(false);
    setInnerSurfaceEnabled3d(false);
    setInnerSurfaceLevel3d(null);
  }, [selectedId, projectId, protocolId, outputName]);

  useEffect(() => {
    if (!active || !liveGridWanted || !usesSurfaceMesh3d || selectedId == null || liveGrid) return;
    const controller = new AbortController();
    let cancelled = false;
    void svc
      .getVolumeData3d(projectId, protocolId, outputName, selectedId, {
        maxDim: liveGridMaxDim,
        method: "binning",
        signal: controller.signal,
      })
      .then((raw) => {
        if (cancelled) return;
        const parsed = normalize3dPayload(raw);
        if (!parsed.values.length || !parsed.dims.x || !parsed.dims.y || !parsed.dims.z) return;
        setLiveGrid({ values: parsed.values, dims: parsed.dims, order: parsed.order });
      })
      .catch(() => {
        // Without the reduced map the surface still updates when released.
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [active, liveGridWanted, usesSurfaceMesh3d, selectedId, liveGrid, svc, projectId, protocolId, outputName, liveGridMaxDim]);

  // The live surface stays until the API surface of the released level arrives.
  useEffect(() => {
    if (surfacePreviewCommitted && !surfaceRefreshing && !mapLoading) {
      setSurfacePreviewLevel(null);
      setSurfacePreviewCommitted(false);
    }
  }, [surfacePreviewCommitted, surfaceRefreshing, mapLoading, surfaceMesh]);

  const innerSurfaceLevelValue = useMemo(() => {
    if (innerSurfaceLevel3d != null) return innerSurfaceLevel3d;
    const top = surfaceLevelRange?.[1] ?? surfaceLevelValue;
    return surfaceLevelValue + 0.5 * (top - surfaceLevelValue);
  }, [innerSurfaceLevel3d, surfaceLevelRange, surfaceLevelValue]);

  const liveSurfaces = useLiveSurfaces(
    usesSurfaceMesh3d ? liveGrid : null,
    {
      preview: surfacePreviewLevel,
      inner: innerSurfaceEnabled3d ? innerSurfaceLevelValue : null,
    },
  );

  const startSurfacePreview = useCallback((level: number) => {
    setLiveGridWanted(true);
    setSurfacePreviewLevel(level);
    setSurfacePreviewCommitted(false);
  }, []);

  const needsVolumeRegions =
    active &&
    colorMode3d === "components" &&
    (
      (viewMode === "map3d" &&
        renderMode3d === "volume") ||
      (viewMode === "slices" &&
        sliceOverlayEnabled)
    );

  const {
    regions: volumeRegions,
    loading: volumeRegionsLoading,
    error: volumeRegionsError,
  } = useVolumeRegions({
    enabled: needsVolumeRegions,
    data: mapData,
    level: surfaceLevelValue,
    minRegionVoxels: 12,
    maxRegions: 96,
  });

  const singleOverlayUrl = useSliceOverlayObjectUrl(
    sliceOverlayEnabled, mapData, volumeRegions, axis, effectiveSliceIndex,
    dims, volumeColorMode3d, surfaceLevelValue, opacity3d, colormap3d,
  );

  const zOverlayUrl = useSliceOverlayObjectUrl(
    sliceOverlayEnabled, mapData, volumeRegions, "z", effectiveSliceIndexZ,
    dims, volumeColorMode3d, surfaceLevelValue, opacity3d, colormap3d,
  );

  const yOverlayUrl = useSliceOverlayObjectUrl(
    sliceOverlayEnabled, mapData, volumeRegions, "y", effectiveSliceIndexY,
    dims, volumeColorMode3d, surfaceLevelValue, opacity3d, colormap3d,
  );

  const xOverlayUrl = useSliceOverlayObjectUrl(
    sliceOverlayEnabled, mapData, volumeRegions, "x", effectiveSliceIndexX,
    dims, volumeColorMode3d, surfaceLevelValue, opacity3d, colormap3d,
  );

  const meshCameraStateKey = useMemo(
    () =>
      `${projectIdNum}:${protocolIdNum}:${outputName}:${String(selectedId ?? "none")}`,
    [projectIdNum, protocolIdNum, outputName, selectedId],
  );

  return (
    <Box
      sx={{
        display: "flex",
        height: "100%",
        width: "100%",
        minHeight: 0,
        minWidth: 0,
        overflow: "hidden",
      }}
    >
      {!expanded3d && (
        <Box
          sx={{
            width: 240,
            borderRight: "1px solid var(--app-n-100)",
            display: "flex",
            flexDirection: "column",
            minHeight: 0,
            overflow: "hidden",
            "& .MuiTypography-subtitle2": { fontSize: "0.82rem" },
            "& .MuiTypography-body2": { fontSize: "0.78rem" },
            "& .MuiTypography-caption": { fontSize: "0.72rem" },
          }}
        >
          <Box sx={{ p: 1.5, flexShrink: 0 }}>
            <Typography variant="subtitle2">Volumes</Typography>
            <Typography variant="caption" color="text.secondary">
              {loadingList ? "" : `${visibleVolumes.length} of ${volumes.length} item(s)`}
            </Typography>
          </Box>
          <Divider />
          <Box sx={{ flex: 1, minHeight: 0, overflow: "auto" }}>
            {loadingList ? (
              <Box sx={{ p: 2, display: "flex", gap: 1, alignItems: "center" }}>
                <CircularProgress size={18} />
                <Typography variant="body2" color="text.secondary">
                  Loading tomograms...
                </Typography>
              </Box>
            ) : listError ? (
              <Box sx={{ p: 2 }}>
                <Typography variant="body2" color="error">
                  {listError}
                </Typography>
              </Box>
            ) : volumes.length === 0 ? (
              <Box sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  No volumes in this output.
                </Typography>
              </Box>
            ) : visibleVolumes.length === 0 ? (
              <Box sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  No tomograms match this review filter.
                </Typography>
              </Box>
            ) : (
              <List dense disablePadding>
                {visibleVolumes.map((v) => {
                  const selected = String(selectedId) === String(v.id);
                  const label = v.label || `Volume ${String(v.id)}`;
                  const reviewStatus = v.scipionItemId != null && reviewedIdSet.has(String(v.scipionItemId))
                    ? "reviewed"
                    : "pending";
                  return (
                    <ListItemButton
                      key={String(v.id)}
                      aria-label={`${label} ${reviewStatus}`}
                      selected={selected}
                      onClick={() => {
                        setSelectedId(v.id);
                        onVolumeSelect?.(v);
                      }}
                      sx={{ px: 1.5, py: 1 }}
                    >
                      <ListItemText
                        primaryTypographyProps={{
                          variant: "body2",
                          noWrap: true,
                        }}
                        primary={label}
                        secondary={reviewStatus}
                      />
                    </ListItemButton>
                  );
                })}
              </List>
            )}
          </Box>
        </Box>
      )}

      <Box
        sx={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        <Paper
          elevation={0}
          square
          sx={{ p: 0.75, borderBottom: "1px solid var(--app-n-100)", flexShrink: 0 }}
        >
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "1fr auto",
              alignItems: "center",
              columnGap: 1.5,
              rowGap: 0.75,
            }}
          >
            <Box sx={{ display: "flex", alignItems: "center", gap: 1.25 }}>
              <ToggleButtonGroup
                size="small"
                exclusive
                value={viewMode}
                onChange={(_, v) => v && setViewMode(v)}
              >
                <ToggleButton value="slices">
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                    <Layers3 size={14} />
                    Slices
                  </Box>
                </ToggleButton>
                <ToggleButton value="map3d">
                  <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                    <BoxIcon size={14} />
                    3D Map
                  </Box>
                </ToggleButton>
                {pClass.toLowerCase().startsWith("setof") && !hideMetadataAction ? (
                  <ToggleButton value="metadata" disabled={!canOpenMetadata}>
                    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
                      <TableLucide size={14} />
                      Metadata
                    </Box>
                  </ToggleButton>
                ) : null}

              </ToggleButtonGroup>
            </Box>

            <Box
              sx={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: 0.75,
                flexWrap: "wrap",
                minWidth: 0,
              }}
            >
              {canShowExternalViewers && (
                <ExternalViewersBar
                  projectId={projectId}
                  protocolId={protocolId}
                  outputName={outputName}
                  objectId={selectedId}
                  objectKind="volume"
                />
              )}

              {viewMode === "map3d" && (
                <Tooltip title={autoRotate3d ? "Pause rotation" : "Play rotation"}>
                  <span>
                    <IconButton
                      size="small"
                      aria-label={autoRotate3d ? "Pause 3D rotation" : "Play 3D rotation"}
                      onClick={() => setAutoRotate3d((v) => !v)}
                      sx={{
                        border: "1px solid",
                        borderColor: "divider",
                        borderRadius: 1.5,
                      }}
                    >
                      {autoRotate3d ? <Pause size={16} /> : <Play size={16} />}
                    </IconButton>
                  </span>
                </Tooltip>
              )}

              {viewMode === "slices" && sliceLayoutMode === "triple" && (
                <Tooltip title={measurementMode ? "Stop measuring" : "Measure physical distance"}>
                  <ToggleButton
                    value="measure"
                    selected={measurementMode}
                    onChange={() => setMeasurementMode((enabled) => !enabled)}
                    size="small"
                    aria-label="Measure distance"
                    sx={{ gap: 0.5, px: 1, textTransform: "none" }}
                  >
                    <Ruler size={15} />
                    Measure
                  </ToggleButton>
                </Tooltip>
              )}

              {viewMode === "map3d" && (
                <Tooltip title="Save image">
                  <IconButton
                    size="small"
                    aria-label="Save 3D image"
                    onClick={(event) => {
                      setImageError3d(null);
                      setImageMenuAnchor(event.currentTarget);
                    }}
                    sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1.5 }}
                  >
                    <Camera size={16} />
                  </IconButton>
                </Tooltip>
              )}

              <Popover
                open={Boolean(imageMenuAnchor)}
                anchorEl={imageMenuAnchor}
                onClose={() => setImageMenuAnchor(null)}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
              >
                <Box
                  role="dialog"
                  aria-label="Save 3D image"
                  sx={{ p: 1.5, width: 240, display: "flex", flexDirection: "column", gap: 1, "& .MuiMenuItem-root": { fontSize: "0.76rem", minHeight: 30 } }}
                >
                  <Typography variant="caption" sx={{ fontWeight: 700 }}>Save image (PNG)</Typography>
                  <TextField
                    size="small"
                    select
                    label="Resolution"
                    value={imageScale3d}
                    onChange={(event) => setImageScale3d(Number(event.target.value))}
                    SelectProps={{ MenuProps: { disablePortal: true } }}
                    sx={{ "& .MuiInputBase-root, & .MuiInputLabel-root": { fontSize: "0.76rem" } }}
                  >
                    <MenuItem value={1}>Screen (×1)</MenuItem>
                    <MenuItem value={2}>High (×2)</MenuItem>
                    <MenuItem value={4}>Print (×4)</MenuItem>
                  </TextField>
                  <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <Typography variant="caption">Transparent background</Typography>
                    <Switch
                      size="small"
                      checked={imageTransparent3d}
                      onChange={(event) => setImageTransparent3d(event.target.checked)}
                      slotProps={{ input: { "aria-label": "Transparent background" } }}
                    />
                  </Box>
                  {imageError3d && <Typography variant="caption" color="error">{imageError3d}</Typography>}
                  <Button
                    size="small"
                    variant="contained"
                    disabled={imageSaving3d}
                    onClick={async () => {
                      const capture = captureImage3dRef.current;
                      if (!capture) {
                        setImageError3d("The 3D view is not ready yet.");
                        return;
                      }
                      setImageSaving3d(true);
                      setImageError3d(null);
                      try {
                        const blob = await capture({ scale: imageScale3d, transparent: imageTransparent3d });
                        downloadBlob(blob, imageFileName(outputName, selectedVolume?.label ?? selectedId, renderMode3d));
                        setImageMenuAnchor(null);
                      } catch (error: any) {
                        setImageError3d(error?.message || "Could not save the image.");
                      } finally {
                        setImageSaving3d(false);
                      }
                    }}
                    sx={{ textTransform: "none" }}
                  >
                    {imageSaving3d ? "Saving…" : "Save PNG"}
                  </Button>
                </Box>
              </Popover>

              {viewMode === "map3d" && (
                <TextField
                  size="small"
                  select
                  value=""
                  aria-label="3D camera preset"
                  onChange={(event) => applyCameraPreset3d(event.target.value as VolumeCameraPreset)}
                  SelectProps={{
                    displayEmpty: true,
                    renderValue: () => "View",
                    MenuProps: { disablePortal: true },
                    SelectDisplayProps: { "aria-label": "3D camera preset" } as React.HTMLAttributes<HTMLDivElement>,
                  }}
                  sx={{ minWidth: 92, "& .MuiInputBase-root": { fontSize: 13.5, height: 32 } }}
                >
                  {CAMERA_PRESET_LABELS.map((item) => (
                    <MenuItem key={item.value} value={item.value} sx={{ fontSize: 13.5 }}>{item.label}</MenuItem>
                  ))}
                </TextField>
              )}

              {viewMode === "map3d" && (
                <Tooltip title="Reset 3D view (double-click)">
                  <IconButton
                    size="small"
                    aria-label="Reset 3D view"
                    onClick={() => setReset3dViewKey((value) => value + 1)}
                    sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1.5 }}
                  >
                    <RotateCcw size={16} />
                  </IconButton>
                </Tooltip>
              )}

              {viewMode === "map3d" && (
                <Tooltip title={expanded3d ? "Restore panels (Esc)" : "Expand 3D view"}>
                  <IconButton
                    size="small"
                    aria-label={expanded3d ? "Restore 3D panels" : "Expand 3D view"}
                    onClick={() => setExpanded3d((value) => !value)}
                    sx={{ border: "1px solid", borderColor: "divider", borderRadius: 1.5 }}
                  >
                    {expanded3d ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
                  </IconButton>
                </Tooltip>
              )}

              {viewMode === "slices" && sliceLayoutMode === "single" && (
                <Box
                  sx={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 0.5,
                    cursor: "default",
                  }}
                >
                  <ZoomIn size={14} style={{ opacity: 0.6 }} />
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{
                      fontVariantNumeric: "tabular-nums",
                      minWidth: "5ch",
                      textAlign: "right",
                    }}
                  >
                    {Math.round(zoomMul * 100)}%
                  </Typography>
                </Box>
              )}
            </Box>
          </Box>
        </Paper>

        <Box sx={{ flex: 1, display: "flex", minHeight: 0, minWidth: 0, overflow: "hidden" }}>
          <Box
            sx={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              minWidth: 0,
              minHeight: 0,
              overflow: "hidden",
            }}
          >
            <Box
              ref={viewerRef}
              onDoubleClick={
                viewMode === "slices" && sliceLayoutMode === "single"
                  ? fitZoom
                  : undefined
              }
              sx={{
                flex: 1,
                minHeight: 0,
                display: "flex",
                alignItems: viewMode === "metadata" ? "stretch" : "center",
                justifyContent: viewMode === "metadata" ? "stretch" : "center",
                p: viewMode === "metadata" ? 0 : expanded3d ? 0.25 : 1.0,
                overflow: viewMode === "metadata" ? "auto" : "hidden",
                position: "relative",
                cursor: "default",
                bgcolor: "background.default",
              }}
              title={
                viewMode === "slices" && sliceLayoutMode === "single"
                  ? "Wheel: zoom | Ctrl+drag: pan | Double-click: fit"
                  : undefined
              }
            >
              {switchingNoteVisible && (
                <Box
                  role="status"
                  aria-label="Loading the selected volume"
                  sx={{
                    position: "absolute", top: 8, right: 8, zIndex: 4, pointerEvents: "none",
                    display: "flex", alignItems: "center", gap: 0.75, px: 1.25, py: 0.5, borderRadius: 999,
                    bgcolor: "rgba(17,24,39,0.72)", color: "#fff", fontSize: 13.5,
                  }}
                >
                  <CircularProgress size={14} sx={{ color: "#fff" }} />
                  Loading…
                </Box>
              )}
              {viewerLoadingVisible ? (
                <Box sx={{ display: "flex", gap: 1, alignItems: "center", color: "text.secondary" }}>
                  <CircularProgress size={18} />
                  <Typography variant="body2">
                    {viewMode === "map3d"
                      ? "Loading 3D map..."
                      : volumeSwitching
                        ? "Loading tomogram..."
                        : "Loading slices..."}
                  </Typography>
                </Box>
              ) : metaError ? (
                <Typography variant="body2" color="error">
                  {metaError}
                </Typography>
              ) : selectedId == null ? (
                <Typography variant="body2" color="text.secondary">
                  Select a volume
                </Typography>
              ) : viewMode === "metadata" ? (
                <Box sx={{ width: "100%", height: "100%", minHeight: 0 }}>
                  {canOpenMetadata ? (
                    <MetadataViewer
                      projectId={projectIdNum}
                      protocolId={protocolIdNum}
                      outputName={outputName}
                      outputClassName={pointerClass || undefined}
                      onClose={() => setViewMode("slices")}
                      embedded={true}
                    />
                  ) : (
                    <Typography variant="body2" color="text.secondary">
                      Metadata view requires numeric projectId/protocolId.
                    </Typography>
                  )}
                </Box>
              ) : viewMode === "slices" ? (
                sliceLayoutMode === "triple" ? (
                  <OrthoSlicesGrid
                    dims={dims}
                    zSlice={zSlice}
                    ySlice={ySlice}
                    xSlice={xSlice}
                    sliceIndexX={sliceIndexX}
                    sliceIndexY={sliceIndexY}
                    sliceIndexZ={sliceIndexZ}
                    brightness={brightness2d}
                    contrast={contrast2d}
                    zOverlayUrl={zOverlayUrl}
                    yOverlayUrl={yOverlayUrl}
                    xOverlayUrl={xOverlayUrl}
                    measurementMode={measurementMode}
                    measurementResetKey={selectedId}
                    voxelScale={voxelScale}
                    onNavigate={updateOrthoPosition}
                    onNavigateEnd={finishOrthoNavigation}
                    onStepSlice={stepOrthoSlice}
                    focusedAxis={focusedOrthoAxis}
                    onFocusedAxisChange={setFocusedOrthoAxis}
                  />
                ) : imgError ? (
                  <Typography variant="body2" color="error">
                    {imgError}
                  </Typography>
                ) : frontUrl ? (
                  <>
                    <SlicesCanvas
                      url={frontUrl}
                      overlayUrl={singleOverlayUrl}
                      containerW={vw}
                      containerH={vh}
                      scale={renderScale}
                      pan={pan2d}
                      interp={interp2d}
                      sharpen={sharpen2d}
                      brightness={brightness2d}
                      contrast={contrast2d}
                      onNaturalSize={(w, h) => {
                        setNaturalW(w);
                        setNaturalH(h);
                      }}
                    />
                    <SlicesStatusBar
                      axis={axis}
                      sliceIndex={sliceIndex}
                      maxSlice={maxSlice}
                      zoomMul={zoomMul}
                      colormap={colormap}
                      interp={interp2d}
                      sharpen={sharpen2d}
                      brightness={brightness2d}
                      contrast={contrast2d}
                    />
                  </>
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    No image
                  </Typography>
                )
              ) : mapError ? (
                <Typography variant="body2" color="error">
                  {mapError}
                </Typography>
              ) : (
                active &&
                renderMode3d === "volume" &&
                mapData &&
                stats3d &&
                isoRange3d &&
                !gpuError
              ) ? (
                <GpuVolumeView
                  key={`gpu-${view3dGeneration}`}
                  onContextLost={handle3dContextLost}
                  values={mapData.values}
                  dims={mapData.dims}
                  order={mapData.order}
                  rangeMin={stats3d.min}
                  rangeMax={stats3d.max}
                  isoMin={isoRange3d[0]}
                  isoMax={isoRange3d[1]}
                  opacity={opacity3d}
                  colormap={colormap3d}
                  colorMode={volumeColorMode3d}
                  regions={volumeRegions}
                  renderMode="volume"
                  rayMode={rayMode3d}
                  captureRef={captureImage3dRef}
                  autoRotate={autoRotate3d}
                  autoRotateSpeed={0.8}
                  resetViewKey={reset3dViewKey}
                  cameraCommand={cameraCommand3d}
                  clipBounds={clipBounds3d}
                  sliceVisibility={slicePlanes3d}
                  slicePlaneOpacity={slicePlaneOpacity3d}
                  onError={handleMeshError}
                />
              ) : usesSurfaceMesh3d && surfaceMesh && !gpuError ? (
                <MeshVolumeView
                  key={`mesh-${view3dGeneration}`}
                  onContextLost={handle3dContextLost}
                  mesh={surfaceMesh}
                  displayMode={renderMode3d === "mesh" ? "mesh" : "surface"}
                  opacity={opacity3d}
                  colormap={colormap3d}
                  colorMode={colorMode3d}
                  colorValueRange={coloringByResolution ? resolutionLimits : null}
                  angularDistribution={angularSourceKey ? angularDistribution : null}
                  angularSpikeLength={angularSpikeLength}
                  atomicModel={atomicKey ? atomicData : null}
                  atomicStyle={atomicStyle}
                  atomicMoveSteps={atomicSteps}
                  atomicMovePart={atomicMovePart}
                  atomicMoveEnabled={atomicMoveEnabled && !!atomicKey && !!atomicData && !!atomicMovePart}
                  onAtomicMoveChange={handleAtomicMoveChange}
                  renderStyle={meshStyle3d}
                  lengthScale={meshLengthScale}
                  previewMesh={surfacePreviewLevel != null ? liveSurfaces.preview : null}
                  innerMesh={innerSurfaceEnabled3d ? liveSurfaces.inner : null}
                  innerColor={innerSurfaceColor3d}
                  captureRef={captureImage3dRef}
                  autoRotate={autoRotate3d}
                  autoRotateSpeed={3.8}
                  resetViewKey={reset3dViewKey}
                  cameraCommand={cameraCommand3d}
                  clipBounds={clipBounds3d}
                  sliceVisibility={slicePlanes3d}
                  slicePlaneOpacity={slicePlaneOpacity3d}
                  sliceImages={clippingSlices.images}
                  cameraStateKey={meshCameraStateKey}
                  cameraStateRef={meshCameraStateRef}
                  onError={handleMeshError}
                  active={active && viewMode === "map3d"}
                />
              ) : usesSurfaceMesh3d && gpuError ? (
                <Typography variant="body2" color="error">
                  {gpuError}
                </Typography>

              ) : gpuError ? (
                <Typography variant="body2" color="error">
                  {gpuError}
                </Typography>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  3D data is not available for this tomogram.
                </Typography>
              )}
            </Box>
            {viewMode !== "metadata" && !expanded3d && (
              <>
                <Divider />
                <Box sx={{ p: 1.0, display: "flex", gap: 3, flexWrap: "wrap", flexShrink: 0 }}>
                  <MetaItem label="Dims" value={dimsToStringXYZ(dims)} />
                  {"min" in (meta || {}) && <MetaItem label="Min" value={num(meta?.min)} />}
                  {"max" in (meta || {}) && <MetaItem label="Max" value={num(meta?.max)} />}
                  {"mean" in (meta || {}) && <MetaItem label="Mean" value={num(meta?.mean)} />}
                  {"std" in (meta || {}) && <MetaItem label="Std" value={num(meta?.std)} />}
                  {viewMode === "map3d" && mapData?.dims && (
                    <MetaItem
                      label="Downsampled"
                      value={`${mapData.dims.x} × ${mapData.dims.y} × ${mapData.dims.z}`}
                    />
                  )}
                  {viewMode === "map3d" && clippingActive3d && (
                    <MetaItem label="Visible region" value={`${clippedVolumePercent3d}%`} />
                  )}
                  {viewMode === "map3d" && renderMode3d === "surface" && surfaceMesh && (
                    <>
                      <MetaItem
                        label="Surface"
                        value={`${surfaceMesh.vertexCount} vertices / ${surfaceMesh.triangleCount} tris`}
                      />
                      <MetaItem
                        label="Level"
                        value={formatSci(surfaceResolvedLevel ?? surfaceMesh.level)}
                      />
                    </>
                  )}
                </Box>
              </>
            )}
          </Box>

          {viewMode !== "metadata" && !expanded3d && (
            <>
              <Divider orientation="vertical" flexItem />
              <Box
                sx={{
                  flexBasis: panelBasis,
                  flexShrink: 0,
                  minWidth: panelBasis,
                  maxWidth: panelBasis,
                  p: 1.25,
                  display: "flex",
                  flexDirection: "column",
                  bgcolor: "background.paper",
                  gap: 1,
                  minHeight: 0,
                  overflow: "hidden",
                  "& .MuiTypography-body2": { fontSize: "0.78rem" },
                  "& .MuiTypography-caption": { fontSize: "0.72rem" },
                  "& .MuiButton-root, & .MuiToggleButton-root": {
                    fontSize: "0.74rem",
                    textTransform: "none",
                  },
                  "& .MuiFormControlLabel-label": { fontSize: "0.76rem" },
                  "& .MuiInputBase-root, & .MuiInputLabel-root": {
                    fontSize: "0.76rem",
                  },
                  // The menus open inside the panel: same size as the chosen value.
                  "& .MuiMenuItem-root": {
                    fontSize: "0.76rem",
                    minHeight: 30,
                  },
                }}
              >
                <ToggleButtonGroup
                  size="small"
                  exclusive
                  value={rightTab}
                  onChange={(_, v) => {
                    if (!v) return;
                    setRightTab(v);
                    setShowHistogram(v === "hist");
                  }}
                  sx={{ flexShrink: 0 }}
                >
                  <ToggleButton value="ctrl">{viewMode === "map3d" ? "Map" : "Slices"}</ToggleButton>
                  <ToggleButton value="appearance">Look</ToggleButton>
                  {viewMode === "map3d" && <ToggleButton value="overlays">Overlays</ToggleButton>}
                  <ToggleButton value="hist">Histogram</ToggleButton>
                </ToggleButtonGroup>

                <Box
                  sx={{
                    flex: 1,
                    minHeight: 0,
                    display: "block",
                    flexDirection: "column",
                    overflowY: "auto",
                    overflowX: "hidden",
                    pr: 1,
                    pb: 2,
                    mt: 1,
                  }}
                >
                  {(rightTab === "ctrl" || rightTab === "appearance") && viewMode === "slices" && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25, ml: 1 }}>
                      {rightTab === "ctrl" && (
                        <>
                          <SectionTitle title="Slices" />

                          <ParamRow
                            label="Layout"
                            helpKey="sliceLayout"
                            onHelp={openHelp}
                            control={
                              <ToggleButtonGroup
                                size="small"
                                exclusive
                                value={sliceLayoutMode}
                                onChange={(_, v) => v && setSliceLayoutMode(v)}
                              >
                                <ToggleButton value="single">single</ToggleButton>
                                <ToggleButton value="triple">3 Views</ToggleButton>
                              </ToggleButtonGroup>
                            }
                          />

                          {sliceLayoutMode === "single" ? (
                            <>
                              <ParamRow
                                label="Axis"
                                helpKey="axis"
                                onHelp={openHelp}
                                control={
                                  <ToggleButtonGroup
                                    size="small"
                                    value={axis}
                                    exclusive
                                    onChange={(_, v) => v && setAxis(v)}
                                  >
                                    <ToggleButton value="z">Z</ToggleButton>
                                    <ToggleButton value="y">Y</ToggleButton>
                                    <ToggleButton value="x">X</ToggleButton>
                                  </ToggleButtonGroup>
                                }
                              />

                              <AxisSliceSliderControl
                                title="Slice"
                                helpKey="sliceIndex"
                                onHelp={openHelp}
                                value={Math.min(sliceIndex, maxSlice)}
                                min={0}
                                max={maxSlice}
                                onChange={(v) => {
                                  setDraggingSlice("single");
                                  setSliceIndex(v);
                                }}
                                onChangeCommitted={(v) => {
                                  setSliceIndex(v);
                                  setDraggingSlice((current) => current === "single" ? null : current);
                                }}
                                disabled={!readySlices}
                              />
                            </>
                          ) : (
                            <>
                              <AxisSliceSliderControl
                                title="Slice Z"
                                helpKey="sliceIndexZ"
                                onHelp={openHelp}
                                value={Math.min(sliceIndexZ, maxSliceZ)}
                                min={0}
                                max={maxSliceZ}
                                onChange={(v) => {
                                  setDraggingSlice("z");
                                  setSliceIndexZ(v);
                                }}
                                onChangeCommitted={(v) => {
                                  setSliceIndexZ(v);
                                  setDraggingSlice((current) => current === "z" ? null : current);
                                }}
                                disabled={!readyTripleSlices}
                                axisColor={ORTHO_AXIS_COLORS.z}
                              />
                              <AxisSliceSliderControl
                                title="Slice Y"
                                helpKey="sliceIndexY"
                                onHelp={openHelp}
                                value={Math.min(sliceIndexY, maxSliceY)}
                                min={0}
                                max={maxSliceY}
                                onChange={(v) => {
                                  setDraggingSlice("y");
                                  setSliceIndexY(v);
                                }}
                                onChangeCommitted={(v) => {
                                  setSliceIndexY(v);
                                  setDraggingSlice((current) => current === "y" ? null : current);
                                }}
                                disabled={!readyTripleSlices}
                                axisColor={ORTHO_AXIS_COLORS.y}
                              />
                              <AxisSliceSliderControl
                                title="Slice X"
                                helpKey="sliceIndexX"
                                onHelp={openHelp}
                                value={Math.min(sliceIndexX, maxSliceX)}
                                min={0}
                                max={maxSliceX}
                                onChange={(v) => {
                                  setDraggingSlice("x");
                                  setSliceIndexX(v);
                                }}
                                onChangeCommitted={(v) => {
                                  setSliceIndexX(v);
                                  setDraggingSlice((current) => current === "x" ? null : current);
                                }}
                                disabled={!readyTripleSlices}
                                axisColor={ORTHO_AXIS_COLORS.x}
                              />
                            </>
                          )}
                        </>
                      )}
                      {rightTab === "appearance" && (
                        <>
                          <SectionTitle title="Image" />

                          <ParamRow
                            label="Colormap"
                            helpKey="colormap2d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={colormap}
                                onChange={(e) => setColormap(e.target.value)}
                                SelectProps={{ MenuProps: { disablePortal: true } }}
                              >
                                {CMAP_OPTIONS.map((cm) => (
                                  <MenuItem key={cm} value={cm}>{cm}</MenuItem>
                                ))}
                              </TextField>
                            }
                          />

                          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <Typography variant="caption" color="text.secondary">
                              Brightness & contrast
                            </Typography>
                            <Button
                              size="small"
                              onClick={() => {
                                setBrightness2d(0);
                                setContrast2d(1);
                              }}
                              sx={{ minWidth: 0, textTransform: "none" }}
                            >
                              Reset
                            </Button>
                          </Box>

                          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                            <Box sx={{ display: "inline-flex", gap: 0.5, alignItems: "center" }}>
                              <Typography variant="caption" color="text.secondary">
                                Brightness
                              </Typography>
                              <IconButton size="small" onClick={openHelp("brightness2d")}>
                                <HelpCircle size={14} />
                              </IconButton>
                            </Box>
                            <Slider
                              size="small"
                              value={brightness2d}
                              min={-1}
                              max={1}
                              step={0.02}
                              onChange={(_, v) => setBrightness2d(v as number)}
                              valueLabelDisplay="auto"
                              valueLabelFormat={(v) =>
                                `${Math.round((1 + (v as number)) * 100)}%`
                              }
                            />
                          </Box>

                          <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
                            <Box sx={{ display: "inline-flex", gap: 0.5, alignItems: "center" }}>
                              <Typography variant="caption" color="text.secondary">
                                Contrast
                              </Typography>
                              <IconButton size="small" onClick={openHelp("contrast2d")}>
                                <HelpCircle size={14} />
                              </IconButton>
                            </Box>
                            <Slider
                              size="small"
                              value={contrast2d}
                              min={0.5}
                              max={2}
                              step={0.02}
                              onChange={(_, v) => setContrast2d(v as number)}
                              valueLabelDisplay="auto"
                              valueLabelFormat={(v) =>
                                `${Math.round((v as number) * 100)}%`
                              }
                            />
                          </Box>

                          {sliceLayoutMode === "single" && (
                            <>
                          <ParamRow
                            label="Interpolation"
                            helpKey="interp2d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={interp2d}
                                onChange={(e) => setInterp2d(e.target.value as Interp2d)}
                                SelectProps={{
                                  MenuProps: { disablePortal: true },
                                  inputProps: {
                                    "aria-label": "Slice interpolation",
                                  },
                                }}
                              >
                                <MenuItem value="nearest">nearest</MenuItem>
                                <MenuItem value="linear">linear</MenuItem>
                                <MenuItem value="high">high</MenuItem>
                              </TextField>
                            }
                          />

                          <ParamRow
                            label="Sharpen"
                            helpKey="sharpen2d"
                            onHelp={openHelp}
                            control={
                              <ToggleButtonGroup
                                size="small"
                                exclusive
                                value={sharpen2d ? "on" : "off"}
                                onChange={(_, v) => {
                                  if (v === "on") setSharpen2d(true);
                                  if (v === "off") setSharpen2d(false);
                                }}
                              >
                                <ToggleButton value="off">off</ToggleButton>
                                <ToggleButton value="on">on</ToggleButton>
                              </ToggleButtonGroup>
                            }
                          />
                            </>
                          )}

                          <Divider />

                          <CollapsibleSection
                            title="Color overlay"
                            summary={sliceOverlayEnabled ? (COLOR_OVERLAY_NAMES[volumeColorMode3d] ?? "on") : ""}
                          >
                          <ParamRow
                            label="Color"
                            helpKey="sliceColorOverlay"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={
                                  sliceOverlayEnabled
                                    ? volumeColorMode3d
                                    : "off"
                                }
                                onChange={(event) => {
                                  const value = event.target.value;

                                  if (value === "off") {
                                    setSliceOverlayEnabled(false);
                                    return;
                                  }

                                  setSliceOverlayEnabled(true);
                                  setColorMode3d(
                                    value as MeshColorMode3d,
                                  );
                                }}
                                SelectProps={{
                                  MenuProps: { disablePortal: true },
                                  SelectDisplayProps: { "aria-label": "Slice color overlay" } as React.HTMLAttributes<HTMLDivElement>,
                                }}
                              >
                                <MenuItem value="off">off</MenuItem>
                                <MenuItem value="solid">solid</MenuItem>
                                <MenuItem value="density">density</MenuItem>
                                <MenuItem value="components">regions</MenuItem>
                              </TextField>
                            }
                          />

                          {sliceOverlayEnabled ? (
                            <>
                              <ParamRow
                                label="Colormap"
                                helpKey="colormap3d"
                                onHelp={openHelp}
                                control={
                                  <TextField
                                    size="small"
                                    select
                                    value={colormap3d}
                                    disabled={colorMode3d === "components"}
                                    onChange={(event) =>
                                      setColormap3d(event.target.value)
                                    }
                                    SelectProps={{
                                      MenuProps: { disablePortal: true },
                                    }}
                                  >
                                    {CMAP_OPTIONS.map((cm) => (
                                      <MenuItem key={cm} value={cm}>
                                        {cm}
                                      </MenuItem>
                                    ))}
                                  </TextField>
                                }
                              />

                              <ParamRow
                                label="Opacity"
                                helpKey="opacity3d"
                                onHelp={openHelp}
                                control={
                                  <Slider
                                    size="small"
                                    value={opacity3d}
                                    min={0.05}
                                    max={1}
                                    step={0.05}
                                    onChange={(_, value) =>
                                      setOpacity3d(value as number)
                                    }
                                  />
                                }
                              />

                              {surfaceLevelRange ? (
                                <SurfaceLevelHistogramSlider
                                  histogram={histogram}
                                  loading={histLoading}
                                  error={histError}
                                  displayRange={surfaceLevelRange}
                                  validRange={surfaceLevelRange}
                                  value={surfaceLevelValue}
                                  disabled={false}
                                  onHelp={openHelp("surfaceLevel3d")}
                                  onChange={(level) =>
                                    setSurfaceLevel3d(level)
                                  }
                                  onCommit={(level) =>
                                    setSurfaceLevel3d(level)
                                  }
                                />
                              ) : null}

                              {volumeRegionsLoading ? (
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                >
                                  Detecting 3D regions…
                                </Typography>
                              ) : null}

                              {volumeRegionsError ? (
                                <Typography
                                  variant="caption"
                                  color="warning.main"
                                >
                                  {volumeRegionsError}
                                </Typography>
                              ) : null}
                            </>
                          ) : null}
                          </CollapsibleSection>
                        </>
                      )}

                      {rightTab === "ctrl" && (
                        <>
                          <Divider />

                          {sliceLayoutMode === "single" && (
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={fitZoom}
                              sx={{ textTransform: "none" }}
                            >
                              Fit + reset pan
                            </Button>
                          )}

                          <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>
                            {sliceLayoutMode === "single"
                              ? "The wheel zooms; Ctrl + drag or the middle button moves the slice."
                              : "Click a view to move the crosshair; the three views follow it."}
                          </Typography>
                        </>
                      )}
                    </Box>
                  )}

                  {rightTab === "ctrl" && viewMode === "map3d" && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25, marginRight: "12px" }}>
                      <SectionTitle title="Display" />
                          <ParamRow
                            label="Mode"
                            helpKey="isoRenderMode3d"
                            onHelp={openHelp}
                            control={
                              <ToggleButtonGroup
                                size="small"
                                exclusive
                                value={renderMode3d}
                                onChange={(_, v) => v && setRenderMode3d(v)}
                              >
                                 <ToggleButton value="volume">volume</ToggleButton> 
                                <ToggleButton value="surface">surface</ToggleButton>
                                <ToggleButton value="mesh">mesh</ToggleButton>
                              </ToggleButtonGroup>
                            }
                          />

                          {renderMode3d === "volume" ? (
                            <>
                              <ParamRow
                                label="Rays"
                                helpKey="rayMode3d"
                                onHelp={openHelp}
                                control={
                                  <ToggleButtonGroup
                                    size="small"
                                    exclusive
                                    value={rayMode3d}
                                    onChange={(_, value) => value && setRayMode3d(value as VolumeRayMode)}
                                  >
                                    <ToggleButton value="dvr">blend</ToggleButton>
                                    <ToggleButton value="mip">MIP</ToggleButton>
                                    <ToggleButton value="iso">iso</ToggleButton>
                                  </ToggleButtonGroup>
                                }
                              />
                              <Box>
                                <Box
                                  sx={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                  }}
                                >
                                  <Typography
                                    variant="caption"
                                    color="text.secondary"
                                  >
                                    Density window
                                  </Typography>

                                  <IconButton
                                    size="small"
                                    onClick={openHelp("volumeWindow3d")}
                                  >
                                    <HelpCircle size={14} />
                                  </IconButton>
                                </Box>

                                <Slider
                                  size="small"
                                  value={thrPct}
                                  min={0}
                                  max={100}
                                  step={1}
                                  disableSwap
                                  onChange={(_, value) =>
                                    setThrPct(
                                      value as [number, number],
                                    )
                                  }
                                  valueLabelDisplay="auto"
                                  valueLabelFormat={(value) =>
                                    `${value}%`
                                  }
                                />
                              </Box>

                              {colorMode3d === "components" &&
                                surfaceLevelRange ? (
                                <SurfaceLevelHistogramSlider
                                  histogram={histogram}
                                  loading={histLoading}
                                  error={histError}
                                  displayRange={surfaceLevelRange}
                                  validRange={surfaceLevelRange}
                                  value={surfaceLevelValue}
                                  disabled={false}
                                  onHelp={openHelp("surfaceLevel3d")}
                                  onChange={(level) =>
                                    setSurfaceLevel3d(level)
                                  }
                                  onCommit={(level) =>
                                    setSurfaceLevel3d(level)
                                  }
                                />
                              ) : null}

                              {volumeRegionsLoading ? (
                                <Typography
                                  variant="caption"
                                  color="text.secondary"
                                >
                                  Detecting 3D regions…
                                </Typography>
                              ) : null}
                            </>
                          ) : null}

                      {usesSurfaceMesh3d && (
                        <>
                              {surfaceLevelRange && (
                                <SurfaceLevelHistogramSlider
                                  histogram={histogram}
                                  loading={histLoading}
                                  error={histError}
                                  displayRange={surfaceLevelRange}
                                  validRange={surfaceLevelRange ?? surfaceLevelRange}
                                  value={surfaceLevelValue}
                                  disabled={selectedId == null || mapLoading}
                                  onHelp={openHelp("surfaceLevel3d")}
                                  onChange={(level) => {
                                    setSurfaceLevel3d(level);
                                    startSurfacePreview(level);
                                  }}
                                  onCommit={(level) => {
                                    setSurfaceLevel3d(level);
                                    setSurfacePreviewLevel(level);
                                    setSurfacePreviewCommitted(true);
                                    void reloadSurfaceMesh(level, { silent: true });
                                  }}
                                />
                              )}

                              <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
                                <Button
                                  size="small"
                                  variant="outlined"
                                  disabled={selectedId == null || mapLoading || surfaceRefreshing}
                                  onClick={() => {
                                    setSurfaceLevel3d(null);
                                    void reloadSurfaceMesh(null, { silent: true });
                                  }}
                                  sx={{ textTransform: "none", borderRadius: 1.5 }}
                                >
                                  Auto contour
                                </Button>

                                {surfaceRefreshing && (
                                  <>
                                    <Typography variant="caption" color="text.secondary">
                                      updating surface…
                                    </Typography>
                                    <Button
                                      size="small"
                                      variant="text"
                                      onClick={cancelSurfaceRefresh}
                                      sx={{ textTransform: "none", minWidth: 0 }}
                                    >
                                      Cancel
                                    </Button>
                                  </>
                                )}
                              </Box>

                              {surfaceRefreshError && (
                                <Typography variant="caption" color="warning.main">
                                  {surfaceRefreshError}
                                </Typography>
                              )}

                              {surfaceResolvedLevel != null && (
                                <Typography variant="caption" color="text.secondary">
                                  Current contour: {formatSci(surfaceResolvedLevel)}
                                </Typography>
                              )}

                              <ParamRow
                                label="Inner surface"
                                helpKey="innerSurface3d"
                                onHelp={openHelp}
                                control={
                                  <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                                    <Switch
                                      size="small"
                                      checked={innerSurfaceEnabled3d}
                                      disabled={selectedId == null || mapLoading}
                                      onChange={(event) => {
                                        const enabled = event.target.checked;
                                        setInnerSurfaceEnabled3d(enabled);
                                        if (enabled) {
                                          setLiveGridWanted(true);
                                          opacityBeforeInnerRef.current = opacity3d;
                                          if (opacity3d >= 1) setOpacity3d(0.4);
                                        } else if (opacityBeforeInnerRef.current != null) {
                                          // Back to the surface as it was before the inner one.
                                          setOpacity3d(opacityBeforeInnerRef.current);
                                          opacityBeforeInnerRef.current = null;
                                        }
                                      }}
                                      slotProps={{ input: { "aria-label": "Inner surface" } }}
                                    />
                                    {innerSurfaceEnabled3d && (
                                      <input
                                        type="color"
                                        aria-label="Inner surface color"
                                        value={innerSurfaceColor3d}
                                        onChange={(event) => setInnerSurfaceColor3d(event.target.value)}
                                        style={{ width: 32, height: 24, padding: 0, border: "none", background: "none", cursor: "pointer" }}
                                      />
                                    )}
                                    {innerSurfaceEnabled3d && !liveSurfaces.inner && (
                                      <Typography variant="caption" color="text.secondary">computing…</Typography>
                                    )}
                                  </Box>
                                }
                              />

                              {innerSurfaceEnabled3d && surfaceLevelRange && (
                                <SurfaceLevelHistogramSlider
                                  title="Inner contour"
                                  histogram={histogram}
                                  loading={histLoading}
                                  error={histError}
                                  displayRange={surfaceLevelRange}
                                  validRange={surfaceLevelRange}
                                  value={innerSurfaceLevelValue}
                                  onHelp={openHelp("innerSurface3d")}
                                  onChange={(level) => setInnerSurfaceLevel3d(level)}
                                  onCommit={(level) => setInnerSurfaceLevel3d(level)}
                                />
                              )}
                        </>
                      )}

                          {!surfaceLevelRange && (
                            <Typography variant="caption" color="text.secondary">
                              Contour control will be available when the surface is ready.
                            </Typography>
                          )}

                          {usesSurfaceMesh3d && (
                            <>
                              <Divider />
                              <SectionTitle title="Clean surface" />
                              <ParamRow
                                label="Hide dust"
                                helpKey="hideDust3d"
                                onHelp={openHelp}
                                control={
                                  <TextField
                                    size="small"
                                    select
                                    value={surfaceDust3d}
                                    disabled={
                                      selectedId == null ||
                                      mapLoading ||
                                      surfaceRefreshing
                                    }
                                    onChange={(event) => {
                                      const value = Number(event.target.value);

                                      setSurfaceDust3d(value);

                                      if (surfaceMesh) {
                                        void reloadSurfaceMesh(
                                          surfaceLevel3d,
                                          {
                                            silent: true,
                                            minComponentTriangles: value,
                                          },
                                        );
                                      }
                                    }}
                                    SelectProps={{
                                      MenuProps: { disablePortal: true },
                                    }}
                                  >
                                    <MenuItem value={0}>Off</MenuItem>
                                    <MenuItem value={100}>Light</MenuItem>
                                    <MenuItem value={400}>Standard</MenuItem>
                                    <MenuItem value={1000}>Strong</MenuItem>
                                  </TextField>
                                }
                              />

                              <ParamRow
                                label="Smoothing"
                                helpKey="surfaceSmoothing3d"
                                onHelp={openHelp}
                                control={
                                  <TextField
                                    size="small"
                                    select
                                    value={surfaceSmoothing3d}
                                    disabled={
                                      selectedId == null ||
                                      mapLoading ||
                                      surfaceRefreshing
                                    }
                                    onChange={(event) => {
                                      const value = Number(event.target.value);

                                      setSurfaceSmoothing3d(value);

                                      if (surfaceMesh) {
                                        void reloadSurfaceMesh(
                                          surfaceLevel3d,
                                          {
                                            silent: true,
                                            smoothingIterations: value,
                                          },
                                        );
                                      }
                                    }}
                                    SelectProps={{
                                      MenuProps: { disablePortal: true },
                                    }}
                                  >
                                    <MenuItem value={0}>Off</MenuItem>
                                    <MenuItem value={2}>Low</MenuItem>
                                    <MenuItem value={4}>Medium</MenuItem>
                                    <MenuItem value={8}>High</MenuItem>
                                  </TextField>
                                }
                              />
                            </>
                          )}

                      <Divider />

                      <CollapsibleSection
                        title="Clipping & slices"
                        summary={[
                          clippedVolumePercent3d < 100 ? `${clippedVolumePercent3d}% visible` : "",
                          (["x", "y", "z"] as VolumeAxis[]).some((axis) => slicePlanes3d[axis]) ? "slices shown" : "",
                        ].filter(Boolean).join(" · ")}
                      >
                          <VolumeClippingControls
                            bounds={clipBounds3d}
                            dims={dims}
                            sliceVisibility={slicePlanes3d}
                            slicePlaneOpacity={slicePlaneOpacity3d}
                            retainedPercent={clippedVolumePercent3d}
                            onBoundsChange={(axis, range) => { setDraggingClip3d(true); updateClipBounds3d(axis, range); }}
                            onBoundsChangeEnd={() => setDraggingClip3d(false)}
                            onResetBounds={() => { setDraggingClip3d(false); setClipBounds3d(createFullVolumeClipBounds()); }}
                            onSliceVisibilityChange={setSlicePlanes3d}
                            onSlicePlaneOpacityChange={setSlicePlaneOpacity3d}
                            onHelp={openHelp}
                          />
                          {usesSurfaceMesh3d && clippingSlices.loading && <Typography role="status" variant="caption">Loading clipping slices…</Typography>}
                          {usesSurfaceMesh3d && clippingSlices.error && <Box role="alert"><Typography variant="caption" color="error">{clippingSlices.error}</Typography><Button size="small" onClick={clippingSlices.retry}>Retry slices</Button></Box>}
                      </CollapsibleSection>

                      <Divider />

                      <CollapsibleSection title="Data">
                          <ParamRow
                            label="Quality"
                            helpKey="maxDim3d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={maxDim3d}
                                onChange={(e) => setMaxDim3d(Number(e.target.value))}
                                SelectProps={{ MenuProps: { disablePortal: true }, SelectDisplayProps: { "aria-label": "3D quality" } as React.HTMLAttributes<HTMLDivElement> }}
                              >
                                <MenuItem value={128}>Fast</MenuItem>
                                <MenuItem value={256}>Balanced</MenuItem>
                                <MenuItem value={384}>High</MenuItem>
                                <MenuItem value={512}>Maximum</MenuItem>
                              </TextField>
                            }
                          />
                          <ParamRow
                            label="Method"
                            helpKey="method3d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={method3d}
                                onChange={(e) => setMethod3d(e.target.value as any)}
                                SelectProps={{ MenuProps: { disablePortal: true }, SelectDisplayProps: { "aria-label": "3D downsampling method" } as React.HTMLAttributes<HTMLDivElement> }}
                              >
                                <MenuItem value="binning">binning</MenuItem>
                                <MenuItem value="stride">stride</MenuItem>
                                <MenuItem value="none">none</MenuItem>
                              </TextField>
                            }
                          />

                          <Button
                            size="small"
                            variant={dataDirty ? "contained" : "outlined"}
                            onClick={() => void load3d({ force: true })}
                            disabled={selectedId == null || mapLoading}
                            sx={{ textTransform: "none", borderRadius: 1.5 }}
                          >
                            Reload data
                          </Button>
                      </CollapsibleSection>
                    </Box>
                  )}

                  {rightTab === "appearance" && viewMode === "map3d" && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25, marginRight: "12px" }}>
                      <SectionTitle title="Coloring" />
                          <ParamRow
                            label="Coloring"
                            helpKey="colorMode3d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={usesSurfaceMesh3d ? colorMode3d : volumeColorMode3d}
                                onChange={(event) => setColorMode3d(event.target.value as MeshColorMode3d)}
                                SelectProps={{
                                  MenuProps: { disablePortal: true },
                                  SelectDisplayProps: { "aria-label": "Surface coloring" } as React.HTMLAttributes<HTMLDivElement>,
                                }}
                              >
                                <MenuItem value="solid">Solid</MenuItem>
                                <MenuItem value="density">Density</MenuItem>
                                <MenuItem value="components">Regions</MenuItem>
                                {usesSurfaceMesh3d && <MenuItem value="radial">Radial</MenuItem>}
                                {usesSurfaceMesh3d && <MenuItem value="height">Height</MenuItem>}
                                {usesSurfaceMesh3d && <MenuItem value="localResolution">Local resolution</MenuItem>}
                              </TextField>
                            }
                          />
                          {coloringByResolution && (
                            <ResolutionColorControls
                              outputs={resolutionOutputs}
                              outputsError={resolutionOutputsError}
                              sourceKey={resolutionSourceKey}
                              onSourceChange={setResolutionSourceKey}
                              meshRange={surfaceMesh?.colorRange ?? null}
                              meshColored={!!surfaceMesh?.colorValues}
                              limits={resolutionLimits}
                              onLimitsChange={setResolutionLimits}
                              onHelp={openHelp}
                            />
                          )}
                          {usesSurfaceMesh3d && colorMode3d === "solid" && (
                            <SurfaceColorRow
                              color={meshStyle3d.surfaceColor ?? null}
                              onChange={(surfaceColor) => updateMeshStyle3d({ surfaceColor })}
                              onHelp={openHelp}
                            />
                          )}
                          {showColormap3d && (
                          <ParamRow
                            label="Colormap"
                            helpKey="colormap3d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                select
                                value={colormap3d}
                                onChange={(e) => setColormap3d(e.target.value)}
                                SelectProps={{ MenuProps: { disablePortal: true } }}
                              >
                                {CMAP_OPTIONS.map((cm) => (
                                  <MenuItem key={cm} value={cm}>{cm}</MenuItem>
                                ))}
                              </TextField>
                            }
                          />
                          )}

                          <ParamRow
                            label="Opacity"
                            helpKey="opacity3d"
                            onHelp={openHelp}
                            control={
                              <TextField
                                size="small"
                                type="number"
                                value={opacity3d}
                                onChange={(e) => setOpacity3d(clampFloat(e.target.value, 0.05, 1))}
                                inputProps={{ min: 0.05, max: 1, step: 0.05 }}
                              />
                            }
                          />

                          {usesSurfaceMesh3d && (
                            <>
                              <Divider />
                              <CollapsibleSection title="Lighting & scene">
                                <MeshLookControls style={meshStyle3d} onChange={updateMeshStyle3d} onHelp={openHelp} />
                              </CollapsibleSection>
                            </>
                          )}
                    </Box>
                  )}

                  {rightTab === "overlays" && viewMode === "map3d" && (
                    <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25, marginRight: "12px" }}>
                      {usesSurfaceMesh3d ? (
                        <>
                          <SectionTitle title="Atomic model" />
                          {usesSurfaceMesh3d && (
                            <AtomicModelControls
                              models={atomicModels}
                              modelsError={atomicModelsError}
                              modelKey={atomicKey}
                              onModelChange={setAtomicKey}
                              data={atomicData}
                              loading={atomicLoading}
                              error={atomicError}
                              style={atomicStyle}
                              onStyleChange={setAtomicStyle}
                              onHelp={openHelp}
                              moveEnabled={atomicMoveEnabled}
                              onMoveEnabledChange={setAtomicMoveEnabled}
                              moved={atomicMoved}
                              partChoice={atomicPartChoice}
                              onPartChoiceChange={setAtomicPartChoice}
                              partValid={!!atomicMovePart}
                              joins={atomicJoins}
                              canUndo={atomicSteps.length > 0}
                              onUndo={() => setAtomicSteps((steps) => steps.slice(0, -1))}
                              onReset={() => setAtomicSteps([])}
                              canSave={typeof svc?.saveAtomicModelFit === "function"}
                              canFit={typeof svc?.fitAtomicModelToMap === "function" && atomicMovePart != null}
                              fitting={atomicMapFitting}
                              onFit={fitAtomicToMap}
                              saving={atomicFitSaving}
                              saveMessage={atomicFitMessage}
                              onSave={saveAtomicFit}
                            />
                          )}

                          <Divider />
                          <SectionTitle title="Angular distribution" />
                          {usesSurfaceMesh3d && (
                            <AngularDistributionControls
                              sets={angularSets}
                              setsError={angularSetsError}
                              sourceKey={angularSourceKey}
                              onSourceChange={setAngularSourceKey}
                              distribution={angularDistribution}
                              loading={angularLoading}
                              error={angularError}
                              spikeLength={angularSpikeLength}
                              onSpikeLengthChange={setAngularSpikeLength}
                              onHelp={openHelp}
                            />
                          )}
                        </>
                      ) : (
                        <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>
                          Atomic models and angular distributions are drawn over the surface: choose surface or mesh in Map.
                        </Typography>
                      )}
                    </Box>
                  )}

                  {rightTab === "hist" && (
                    <Box sx={{ display: "flex", flexDirection: "column", ml: 1, mt: 0.5 }}>
                      {selectedId == null ? (
                        <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
                          Select a volume to see the histogram.
                        </Typography>
                      ) : histLoading ? (
                        <Box sx={{ display: "flex", gap: 1, alignItems: "center", mt: 1 }}>
                          <CircularProgress size={16} />
                          <Typography variant="caption">Loading histogram…</Typography>
                        </Box>
                      ) : histError ? (
                        <Typography variant="caption" color="error" sx={{ mt: 1 }}>
                          {histError}
                        </Typography>
                      ) : histogramPlotData ? (
                        <VolumeHistogramPlot
                          data={histogramPlotData}
                          range={histogramLevelRange}
                          marker={
                            viewMode === "map3d" && usesSurfaceMesh3d && surfaceResolvedLevel != null
                              ? { value: surfaceResolvedLevel, label: `Surface contour: ${formatSci(surfaceResolvedLevel)}` }
                              : null
                          }
                        />
                      ) : (
                        <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
                          No histogram data.
                        </Typography>
                      )}
                    </Box>
                  )}
                </Box>
              </Box>
            </>
          )}
        </Box>
      </Box>

      <Popover
        open={Boolean(helpAnchor && helpKey)}
        anchorEl={helpAnchor}
        onClose={closeHelp}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "left" }}
        disableRestoreFocus
        PaperProps={{ sx: { p: 1.75, maxWidth: 360 } }}
      >
        {helpKey && <HelpContent entry={HELP_TEXT[helpKey]} />}
      </Popover>
    </Box>
  );
}

function VolumeClippingControls({
  bounds,
  dims,
  sliceVisibility,
  slicePlaneOpacity,
  retainedPercent,
  onBoundsChange,
  onBoundsChangeEnd,
  onResetBounds,
  onSliceVisibilityChange,
  onSlicePlaneOpacityChange,
  onHelp,
}: {
  bounds: VolumeClipBounds;
  dims: Record<VolumeAxis, number>;
  sliceVisibility: VolumeSliceVisibility;
  slicePlaneOpacity: number;
  retainedPercent: number;
  onBoundsChange: (
    axis: VolumeAxis,
    range: [number, number],
  ) => void;
  onBoundsChangeEnd: () => void;
  onResetBounds: () => void;
  onSliceVisibilityChange: (
    visibility: VolumeSliceVisibility,
  ) => void;
  onSlicePlaneOpacityChange: (
    opacity: number,
  ) => void;
  onHelp: (
    key: string,
  ) => (
    event: React.MouseEvent<HTMLElement>,
  ) => void;
}) {
  const axes: VolumeAxis[] = ["x", "y", "z"];
  const visibleAxes = axes.filter((axis) => sliceVisibility[axis]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1, ml: 1.5, mr: 0.5, mt: 0.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
          <Typography variant="caption" color="text.secondary">How to clip</Typography>
          <IconButton size="small" aria-label="Clipping help" onClick={onHelp("clipping3d")}>
            <HelpCircle size={14} />
          </IconButton>
        </Box>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.75 }}>
          <Typography variant="caption" color="text.secondary">{retainedPercent}% visible</Typography>
          <Button size="small" onClick={onResetBounds} sx={{ minWidth: 0, textTransform: "none" }}>Reset</Button>
        </Box>
      </Box>

      {axes.map((axis) => (
        <ClipAxisRangeControl
          key={axis}
          axis={axis}
          maxIndex={Math.max(0, dims[axis] - 1)}
          range={bounds[axis]}
          showSlices={sliceVisibility[axis]}
          onChange={(range) => onBoundsChange(axis, range)}
          onChangeEnd={onBoundsChangeEnd}
          onShowSlicesChange={(showSlices) => {
            onSliceVisibilityChange({
              ...sliceVisibility,
              [axis]: showSlices,
            });
          }}
        />
      ))}

      <Box>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
            <Typography variant="caption" color="text.secondary">Slice opacity</Typography>
            <IconButton size="small" onClick={onHelp("slicePlaneOpacity3d")}>
              <HelpCircle size={14} />
            </IconButton>
          </Box>
          <Typography variant="caption" color="text.secondary">{Math.round(slicePlaneOpacity * 100)}%</Typography>
        </Box>
        <Slider
          size="small"
          value={slicePlaneOpacity}
          min={0.05}
          max={0.8}
          step={0.01}
          disabled={visibleAxes.length === 0}
          aria-label="3D clipping slice opacity"
          onChange={(_, value) => onSlicePlaneOpacityChange(value as number)}
        />
      </Box>

      <Typography
        variant="caption"
        color="text.secondary"
      >
        Show slices displays both clipping faces for each enabled axis.
      </Typography>
    </Box>
  );
}

function ClipAxisRangeControl({
  axis,
  maxIndex,
  range,
  showSlices,
  onChange,
  onChangeEnd,
  onShowSlicesChange,
}: {
  axis: VolumeAxis;
  maxIndex: number;
  range: [number, number];
  showSlices: boolean;
  onChange: (range: [number, number]) => void;
  onChangeEnd: () => void;
  onShowSlicesChange: (showSlices: boolean) => void;
}) {
  const sliderMax = Math.max(1, maxIndex);
  const value: [number, number] = [Math.round(range[0] * sliderMax), Math.round(range[1] * sliderMax)];

  return (
    <Box>
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 1,
        }}
      >
        <Typography
          variant="caption"
          sx={{
            color: ORTHO_AXIS_COLORS[axis],
            fontWeight: 700,
          }}
        >
          {axis.toUpperCase()} clip
        </Typography>

        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 0.75,
          }}
        >
          <Typography
            variant="caption"
            color="text.secondary"
          >
            {value[0] + 1}–{value[1] + 1}
          </Typography>

          <ToggleButton
            size="small"
            value="show-slices"
            selected={showSlices}
            aria-label={`Show ${axis.toUpperCase()} clipping slices`}
            onChange={() =>
              onShowSlicesChange(!showSlices)
            }
            sx={{
              px: 0.75,
              py: 0.125,
              minWidth: 0,
              textTransform: "none",
              fontSize: "0.7rem",
            }}
          >
            Show slices
          </ToggleButton>
        </Box>
      </Box>
      <Slider
        size="small"
        value={value}
        min={0}
        max={sliderMax}
        step={1}
        disableSwap
        disabled={maxIndex <= 0}
        getAriaLabel={(thumbIndex) => `${axis.toUpperCase()} clipping ${thumbIndex === 0 ? "minimum" : "maximum"}`}
        valueLabelDisplay="auto"
        valueLabelFormat={(index) => `${(index as number) + 1}`}
        onChangeCommitted={onChangeEnd}
        onChange={(_, rawValue) => {
          const values = rawValue as number[];
          onChange([values[0] / sliderMax, values[1] / sliderMax]);
        }}
        sx={{ color: ORTHO_AXIS_COLORS[axis], py: 0.5 }}
      />
    </Box>
  );
}

function SurfaceLevelHistogramSlider({
  histogram,
  loading,
  error,
  displayRange,
  validRange,
  value,
  disabled,
  onHelp,
  onChange,
  onCommit,
  title = "Contour",
}: {
  title?: string;
  histogram: HistogramData | null;
  loading: boolean;
  error: string | null;
  displayRange: [number, number];
  validRange: [number, number];
  value: number;
  disabled?: boolean;
  onHelp: (e: React.MouseEvent<HTMLElement>) => void;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  const [min, max] = displayRange;

  const displayValue = clampValueToRange(value, displayRange);
  const markerX = max > min ? ((displayValue - min) / (max - min)) * 100 : 50;

  const bars = useMemo(() => {
    if (!histogram?.counts?.length || !histogram?.binEdges?.length) {
      return [];
    }

    const maxCount = Math.max(...histogram.counts.map((count) => Number(count) || 0));
    const maxLogCount = Math.log1p(maxCount);

    if (!Number.isFinite(maxLogCount) || maxLogCount <= 0 || max <= min) {
      return [];
    }
    return histogram.counts
      .map((count, index) => {
        const leftEdge = Number(histogram.binEdges[index]);
        const rightEdge = Number(histogram.binEdges[index + 1]);

        if (
          !Number.isFinite(leftEdge) ||
          !Number.isFinite(rightEdge) ||
          rightEdge <= min ||
          leftEdge >= max
        ) {
          return null;
        }

        const x0 = Math.max(0, ((leftEdge - min) / (max - min)) * 100);
        const x1 = Math.min(100, ((rightEdge - min) / (max - min)) * 100);
        const width = Math.max(0.12, x1 - x0);
        const height = Math.max(1, (Math.log1p(Number(count)) / maxLogCount) * 42);

        return {
          x: x0,
          y: 46 - height,
          width,
          height,
        };
      })
      .filter(Boolean) as Array<{
        x: number;
        y: number;
        width: number;
        height: number;
      }>;
  }, [histogram, min, max]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 0.5 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
          <Typography variant="caption" color="text.secondary">
            {title}
          </Typography>
          <IconButton size="small" onClick={onHelp}>
            <HelpCircle size={14} />
          </IconButton>
        </Box>

        <Typography variant="caption" color="text.secondary">
          {formatSci(displayValue)}
        </Typography>
      </Box>

      <Box
        sx={{
          position: "relative",
          height: 54,
          borderRadius: 1,
          bgcolor: "action.hover",
          overflow: "hidden",
          border: "1px solid",
          borderColor: "divider",
        }}
      >
        {loading ? (
          <Box sx={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Typography variant="caption" color="text.secondary">
              Loading histogram…
            </Typography>
          </Box>
        ) : error ? (
          <Box sx={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", px: 1 }}>
            <Typography variant="caption" color="error" noWrap>
              {error}
            </Typography>
          </Box>
        ) : (
          <Box
            component="svg"
            viewBox="0 0 100 48"
            preserveAspectRatio="none"
            sx={{
              width: "100%",
              height: "100%",
              display: "block",
            }}
          >
            {bars.map((bar, index) => (
              <rect
                key={index}
                x={bar.x}
                y={bar.y}
                width={bar.width}
                height={bar.height}
                fill="currentColor"
                opacity={0.45}
              />
            ))}

            <line
              x1={markerX}
              x2={markerX}
              y1={0}
              y2={48}
              stroke="currentColor"
              strokeWidth={0.9}
              opacity={0.95}
            />
          </Box>
        )}
      </Box>

      <Slider
        size="small"
        value={displayValue}
        min={min}
        max={max}
        step={(max - min) / 700}
        valueLabelDisplay="auto"
        valueLabelFormat={(v) => formatSci(v as number)}
        disabled={disabled || max <= min}
        aria-label={title}
        onChange={(_, v) => {
          const rawValue = Array.isArray(v) ? v[0] : v;
          if (!Number.isFinite(rawValue)) return;

          onChange(clampValueToRange(rawValue as number, displayRange));
        }}
        onChangeCommitted={(_, v) => {
          const rawValue = Array.isArray(v) ? v[0] : v;
          if (!Number.isFinite(rawValue)) return;

          const displayLevel = clampValueToRange(rawValue as number, displayRange);
          const renderLevel =
            clampIsoLevelToOpenRange(displayLevel, validRange) ?? displayLevel;

          onCommit(renderLevel);
        }}
      />

      <Box sx={{ display: "flex", justifyContent: "space-between" }}>
        <Typography variant="caption" color="text.secondary">
          {formatSci(min)}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {formatSci(max)}
        </Typography>
      </Box>
    </Box>
  );
}

function AxisSliceSliderControl({
  title,
  helpKey,
  onHelp,
  value,
  min,
  max,
  onChange,
  onChangeCommitted,
  disabled,
  axisColor,
}: {
  title: string;
  helpKey: string;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  onChangeCommitted?: (value: number) => void;
  disabled?: boolean;
  axisColor?: string;
}) {
  const normalizeSliderValue = (v: number | number[]) =>
    Array.isArray(v) ? v[0] : v;
  return (
    <Box sx={{ mt: 0.5 }}>
      <Box sx={{ display: "inline-flex", gap: 0.5, alignItems: "center" }}>
        <Typography variant="caption" color="text.secondary">
          {title}
        </Typography>
        <IconButton size="small" onClick={onHelp(helpKey)}>
          <HelpCircle size={14} />
        </IconButton>
      </Box>

      <SliceSlider
        size="small"
        value={Math.max(min, Math.min(value, max))}
        min={min}
        max={Math.max(min, max)}
        step={1}
        onChange={(_, v) => onChange(normalizeSliderValue(v as number | number[]))}
        onChangeCommitted={(_, v) => {
          onChangeCommitted?.(normalizeSliderValue(v as number | number[]));
        }}
        disabled={disabled}
        valueLabelDisplay="auto"
        valueLabelFormat={(v) => `${(v as number) + 1}`}
        sx={
          axisColor
            ? {
              color: axisColor,
              "& .MuiSlider-rail": {
                opacity: 0.22,
              },
              "& .MuiSlider-thumb": {
                boxShadow: `0 0 0 4px ${axisColor}22`,
              },
              "& .MuiSlider-thumb:hover": {
                boxShadow: `0 0 0 7px ${axisColor}26`,
              },
              "& .MuiSlider-valueLabel": {
                color: axisColor,
              },
            }
            : undefined
        }
      />
      <Box sx={{ display: "flex", justifyContent: "space-between" }}>
        <Typography variant="caption" color="text.secondary">
          {min + 1}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {Math.max(min, max) + 1}
        </Typography>
      </Box>
    </Box>
  );
}

function OrthoSlicesGrid({
  dims,
  zSlice,
  ySlice,
  xSlice,
  sliceIndexX,
  sliceIndexY,
  sliceIndexZ,
  brightness,
  contrast,
  zOverlayUrl,
  yOverlayUrl,
  xOverlayUrl,
  measurementMode,
  measurementResetKey,
  voxelScale,
  onNavigate,
  onNavigateEnd,
  onStepSlice,
  focusedAxis,
  onFocusedAxisChange,
}: {
  dims: Record<"x" | "y" | "z", number>;
  zSlice: SliceImageState;
  ySlice: SliceImageState;
  xSlice: SliceImageState;
  sliceIndexX: number;
  sliceIndexY: number;
  sliceIndexZ: number;
  brightness: number;
  contrast: number;
  zOverlayUrl?: string | null;
  yOverlayUrl?: string | null;
  xOverlayUrl?: string | null;
  measurementMode: boolean;
  measurementResetKey: string | number | null;
  voxelScale: VoxelScale;
  onNavigate: (position: OrthoPosition) => void;
  onNavigateEnd: () => void;
  onStepSlice: (axis: OrthoAxis, delta: number) => void;
  focusedAxis: OrthoAxis | null;
  onFocusedAxisChange: (axis: OrthoAxis | null) => void;
}) {
  const colX = ORTHO_AXIS_COLORS.x;
  const colY = ORTHO_AXIS_COLORS.y;
  const colZ = ORTHO_AXIS_COLORS.z;
  const [activeAxis, setActiveAxis] = useState<"x" | "y" | "z" | null>(null);
  const [viewport, setViewport] = useState<OrthoViewport>(DEFAULT_ORTHO_VIEWPORT);

  const gx = Math.max(1, dims.x || 1);
  const gy = Math.max(1, dims.y || 1);
  const gz = Math.max(1, dims.z || 1);

  useEffect(() => {
    setViewport(DEFAULT_ORTHO_VIEWPORT);
  }, [measurementResetKey, dims.x, dims.y, dims.z]);

  const clampViewportCenter = (value: number, zoom: number) => {
    const margin = 0.5 / zoom;
    return clampFloat(value, margin, 1 - margin);
  };

  const zoomViewport = (
    horizontalAxis: OrthoAxis,
    verticalAxis: OrthoAxis,
    factor: number,
    anchorX: number,
    anchorY: number,
  ) => {
    setViewport((current) => {
      const zoom = clampFloat(current.zoom * factor, 1, 8);
      const appliedFactor = zoom / current.zoom;
      const center = { ...current.center };
      center[horizontalAxis] = clampViewportCenter(anchorX + (center[horizontalAxis] - anchorX) / appliedFactor, zoom);
      center[verticalAxis] = clampViewportCenter(anchorY + (center[verticalAxis] - anchorY) / appliedFactor, zoom);
      return { zoom, center };
    });
  };

  const panViewport = (
    horizontalAxis: OrthoAxis,
    verticalAxis: OrthoAxis,
    deltaX: number,
    deltaY: number,
  ) => {
    setViewport((current) => {
      const center = { ...current.center };
      center[horizontalAxis] = clampViewportCenter(center[horizontalAxis] + deltaX, current.zoom);
      center[verticalAxis] = clampViewportCenter(center[verticalAxis] + deltaY, current.zoom);
      return { ...current, center };
    });
  };

  const resetViewport = () => setViewport(DEFAULT_ORTHO_VIEWPORT);

  return (
    <Box
      sx={{
        width: "100%",
        height: "100%",
        display: "grid",
        gridTemplateColumns: `${gx}fr ${gz}fr`,
        gridTemplateRows: `${gz}fr ${gy}fr`,
        gap: 0.5,
        minWidth: 0,
        minHeight: 0,
        position: "relative",
      }}
    >
      <OrthoSlicePanel
        label="Y (XZ)"
        labelDotColor={colY}
        active={activeAxis === "y"}
        visible={!focusedAxis || focusedAxis === "y"}
        focused={focusedAxis === "y"}
        currentSlice={sliceIndexY}
        maxSlice={Math.max(0, dims.y - 1)}
        gridArea={focusedAxis === "y" ? { col: "1 / 3", row: "1 / 3" } : { col: "1 / 2", row: "1 / 2" }}
        imageUrl={ySlice.url}
        overlayUrl={yOverlayUrl}
        loading={ySlice.loading}
        error={ySlice.error}
        imageWidth={Math.max(1, dims.x)}
        imageHeight={Math.max(1, dims.z)}
        brightness={brightness}
        contrast={contrast}
        measurementMode={measurementMode}
        measurementResetKey={measurementResetKey}
        measurementScaleX={voxelScale.x}
        measurementScaleY={voxelScale.z}
        measurementUnit={voxelScale.unit}
        viewport={viewport}
        viewportHorizontalAxis="x"
        viewportVerticalAxis="z"
        crossV={{
          pos: clampInt(sliceIndexX, 0, Math.max(0, dims.x - 1)),
          color: colX,
          max: Math.max(1, dims.x),
        }}
        crossH={{
          pos: clampInt(sliceIndexZ, 0, Math.max(0, dims.z - 1)),
          color: colZ,
          max: Math.max(1, dims.z),
        }}
        onNavigate={(imageX, imageY) => onNavigate({ x: imageX, z: imageY })}
        onNavigationStart={() => setActiveAxis("y")}
        onNavigationEnd={onNavigateEnd}
        onStepSlice={(delta) => {
          setActiveAxis("y");
          onStepSlice("y", delta);
        }}
        onViewportZoom={(factor, anchorX, anchorY) => {
          setActiveAxis("y");
          zoomViewport("x", "z", factor, anchorX, anchorY);
        }}
        onViewportPan={(deltaX, deltaY) => {
          setActiveAxis("y");
          panViewport("x", "z", deltaX, deltaY);
        }}
        onToggleFocus={() => onFocusedAxisChange(focusedAxis === "y" ? null : "y")}
      />

      <OrthoSlicePanel
        label="Z (XY)"
        labelDotColor={colZ}
        active={activeAxis === "z"}
        visible={!focusedAxis || focusedAxis === "z"}
        focused={focusedAxis === "z"}
        currentSlice={sliceIndexZ}
        maxSlice={Math.max(0, dims.z - 1)}
        gridArea={focusedAxis === "z" ? { col: "1 / 3", row: "1 / 3" } : { col: "1 / 2", row: "2 / 3" }}
        imageUrl={zSlice.url}
        overlayUrl={zOverlayUrl}
        loading={zSlice.loading}
        error={zSlice.error}
        imageWidth={Math.max(1, dims.x)}
        imageHeight={Math.max(1, dims.y)}
        brightness={brightness}
        contrast={contrast}
        measurementMode={measurementMode}
        measurementResetKey={measurementResetKey}
        measurementScaleX={voxelScale.x}
        measurementScaleY={voxelScale.y}
        measurementUnit={voxelScale.unit}
        viewport={viewport}
        viewportHorizontalAxis="x"
        viewportVerticalAxis="y"
        crossV={{
          pos: clampInt(sliceIndexX, 0, Math.max(0, dims.x - 1)),
          color: colX,
          max: Math.max(1, dims.x),
        }}
        crossH={{
          pos: clampInt(sliceIndexY, 0, Math.max(0, dims.y - 1)),
          color: colY,
          max: Math.max(1, dims.y),
        }}
        onNavigate={(imageX, imageY) => onNavigate({ x: imageX, y: imageY })}
        onNavigationStart={() => setActiveAxis("z")}
        onNavigationEnd={onNavigateEnd}
        onStepSlice={(delta) => {
          setActiveAxis("z");
          onStepSlice("z", delta);
        }}
        onViewportZoom={(factor, anchorX, anchorY) => {
          setActiveAxis("z");
          zoomViewport("x", "y", factor, anchorX, anchorY);
        }}
        onViewportPan={(deltaX, deltaY) => {
          setActiveAxis("z");
          panViewport("x", "y", deltaX, deltaY);
        }}
        onToggleFocus={() => onFocusedAxisChange(focusedAxis === "z" ? null : "z")}
      />

      <OrthoSlicePanel
        label="X (YZ)"
        labelDotColor={colX}
        active={activeAxis === "x"}
        visible={!focusedAxis || focusedAxis === "x"}
        focused={focusedAxis === "x"}
        currentSlice={sliceIndexX}
        maxSlice={Math.max(0, dims.x - 1)}
        gridArea={focusedAxis === "x" ? { col: "1 / 3", row: "1 / 3" } : { col: "2 / 3", row: "2 / 3" }}
        imageUrl={xSlice.url}
        overlayUrl={xOverlayUrl}
        loading={xSlice.loading}
        error={xSlice.error}
        imageWidth={Math.max(1, dims.y)}
        imageHeight={Math.max(1, dims.z)}
        brightness={brightness}
        contrast={contrast}
        rotate90
        measurementMode={measurementMode}
        measurementResetKey={measurementResetKey}
        measurementScaleX={voxelScale.y}
        measurementScaleY={voxelScale.z}
        measurementUnit={voxelScale.unit}
        viewport={viewport}
        viewportHorizontalAxis="y"
        viewportVerticalAxis="z"
        crossV={{
          pos: clampInt(sliceIndexY, 0, Math.max(0, dims.y - 1)),
          color: colY,
          max: Math.max(1, dims.y),
        }}
        crossH={{
          pos: clampInt(sliceIndexZ, 0, Math.max(0, dims.z - 1)),
          color: colZ,
          max: Math.max(1, dims.z),
        }}
        onNavigate={(imageX, imageY) => onNavigate({ y: imageX, z: imageY })}
        onNavigationStart={() => setActiveAxis("x")}
        onNavigationEnd={onNavigateEnd}
        onStepSlice={(delta) => {
          setActiveAxis("x");
          onStepSlice("x", delta);
        }}
        onViewportZoom={(factor, anchorX, anchorY) => {
          setActiveAxis("x");
          zoomViewport("y", "z", factor, anchorX, anchorY);
        }}
        onViewportPan={(deltaX, deltaY) => {
          setActiveAxis("x");
          panViewport("y", "z", deltaX, deltaY);
        }}
        onToggleFocus={() => onFocusedAxisChange(focusedAxis === "x" ? null : "x")}
      />

      <Tooltip title="Reset zoom and pan">
        <span style={{ position: "absolute", right: 7, bottom: 7, zIndex: 3 }}>
          <IconButton
            size="small"
            aria-label="Reset orthogonal zoom and pan"
            onClick={resetViewport}
            disabled={viewport.zoom === 1 && Object.values(viewport.center).every((value) => value === 0.5)}
            sx={{
              width: 28,
              height: 28,
              color: "common.white",
              bgcolor: "rgba(0,0,0,0.55)",
              backdropFilter: "blur(3px)",
              "&:hover": { bgcolor: "rgba(0,0,0,0.78)" },
              "&.Mui-disabled": { color: "rgba(255,255,255,0.42)", bgcolor: "rgba(0,0,0,0.28)" },
            }}
          >
            <RotateCcw size={15} />
          </IconButton>
        </span>
      </Tooltip>
    </Box>
  );
}

function OrthoSlicePanel({
  label,
  labelDotColor,
  gridArea,
  imageUrl,
  overlayUrl,
  loading,
  error,
  imageWidth,
  imageHeight,
  brightness,
  contrast,
  rotate90 = false,
  measurementMode,
  measurementResetKey,
  measurementScaleX,
  measurementScaleY,
  measurementUnit,
  viewport,
  viewportHorizontalAxis,
  viewportVerticalAxis,
  crossV,
  crossH,
  active = false,
  visible = true,
  focused = false,
  currentSlice,
  maxSlice,
  onNavigate,
  onNavigationStart,
  onNavigationEnd,
  onStepSlice,
  onViewportZoom,
  onViewportPan,
  onToggleFocus,
}: {
  label: string;
  labelDotColor?: string;
  gridArea: { col: string; row: string };
  imageUrl: string | null;
  overlayUrl?: string | null;
  loading: boolean;
  error: string | null;
  imageWidth: number;
  imageHeight: number;
  brightness: number;
  contrast: number;
  rotate90?: boolean;
  measurementMode: boolean;
  measurementResetKey: string | number | null;
  measurementScaleX: number;
  measurementScaleY: number;
  measurementUnit: "Å" | "px";
  viewport: OrthoViewport;
  viewportHorizontalAxis: OrthoAxis;
  viewportVerticalAxis: OrthoAxis;
  crossV?: { pos: number; color: string; max: number };
  crossH?: { pos: number; color: string; max: number };
  active?: boolean;
  visible?: boolean;
  focused?: boolean;
  currentSlice: number;
  maxSlice: number;
  onNavigate?: (imageX: number, imageY: number) => void;
  onNavigationStart?: () => void;
  onNavigationEnd?: () => void;
  onStepSlice?: (delta: number) => void;
  onViewportZoom?: (factor: number, anchorX: number, anchorY: number) => void;
  onViewportPan?: (deltaX: number, deltaY: number) => void;
  onToggleFocus?: () => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointerDragRef = useRef<number | null>(null);
  const measurementPointerRef = useRef<number | null>(null);
  const panPointerRef = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);
  const [measurement, setMeasurement] = useState<SliceMeasurement | null>(null);
  // The slice view's size on screen, to draw the measurement's text at a fixed size whatever the zoom
  const [svgScreenSize, setSvgScreenSize] = useState<{ width: number; height: number } | null>(null);
  const viewBoxW = rotate90 ? imageHeight : imageWidth;
  const viewBoxH = rotate90 ? imageWidth : imageHeight;
  const viewportCenterX = viewport.center[viewportHorizontalAxis];
  const viewportCenterY = viewport.center[viewportVerticalAxis];
  const viewportWidth = viewBoxW / viewport.zoom;
  const viewportHeight = viewBoxH / viewport.zoom;
  const viewportX = rotate90 ? (1 - viewportCenterY) * viewBoxW - viewportWidth / 2 : viewportCenterX * viewBoxW - viewportWidth / 2;
  const viewportY = rotate90 ? viewportCenterX * viewBoxH - viewportHeight / 2 : viewportCenterY * viewBoxH - viewportHeight / 2;
  const filterCss = `brightness(${1 + brightness}) contrast(${contrast})`;

  useEffect(() => {
    setMeasurement(null);
    measurementPointerRef.current = null;
  }, [measurementResetKey, currentSlice]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !imageUrl || typeof ResizeObserver === "undefined") return;
    const read = () => {
      const { width, height } = svg.getBoundingClientRect();
      if (width > 0 && height > 0) setSvgScreenSize({ width, height });
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [imageUrl]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !imageUrl) return;

    const preventBrowserWheelDefault = (event: WheelEvent) => {
      if (event.deltaY !== 0) event.preventDefault();
    };

    svg.addEventListener("wheel", preventBrowserWheelDefault, { passive: false });
    return () => svg.removeEventListener("wheel", preventBrowserWheelDefault);
  }, [imageUrl]);

  const imagePointFromClientPoint = (clientX: number, clientY: number, svg: SVGSVGElement): MeasurementPoint | null => {
    if (!imageUrl) return null;

    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || viewportWidth <= 0 || viewportHeight <= 0) return null;

    const scale = Math.min(rect.width / viewportWidth, rect.height / viewportHeight);
    const renderedW = viewportWidth * scale;
    const renderedH = viewportHeight * scale;
    const localX = clientX - rect.left - (rect.width - renderedW) / 2;
    const localY = clientY - rect.top - (rect.height - renderedH) / 2;

    if (localX < 0 || localY < 0 || localX > renderedW || localY > renderedH) return null;

    const u = renderedW > 0 ? localX / renderedW : 0;
    const v = renderedH > 0 ? localY / renderedH : 0;
    const displayX = viewportX + u * viewportWidth;
    const displayY = viewportY + v * viewportHeight;
    const imageX = rotate90
      ? (displayY / viewBoxH) * Math.max(0, imageWidth - 1)
      : (displayX / viewBoxW) * Math.max(0, imageWidth - 1);
    const imageY = rotate90
      ? (1 - displayX / viewBoxW) * Math.max(0, imageHeight - 1)
      : (displayY / viewBoxH) * Math.max(0, imageHeight - 1);

    return {
      x: clampFloat(imageX, 0, Math.max(0, imageWidth - 1)),
      y: clampFloat(imageY, 0, Math.max(0, imageHeight - 1)),
    };
  };

  const panViewportFromClientDelta = (clientDeltaX: number, clientDeltaY: number, svg: SVGSVGElement) => {
    if (!onViewportPan) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || viewportWidth <= 0 || viewportHeight <= 0) return;

    const scale = Math.min(rect.width / viewportWidth, rect.height / viewportHeight);
    const renderedW = viewportWidth * scale;
    const renderedH = viewportHeight * scale;
    if (renderedW <= 0 || renderedH <= 0) return;

    const displayDeltaX = clientDeltaX * viewportWidth / renderedW;
    const displayDeltaY = clientDeltaY * viewportHeight / renderedH;
    const deltaX = rotate90 ? -displayDeltaY / imageWidth : -displayDeltaX / imageWidth;
    const deltaY = rotate90 ? displayDeltaX / imageHeight : -displayDeltaY / imageHeight;
    onViewportPan(deltaX, deltaY);
  };

  const navigateFromClientPoint = (clientX: number, clientY: number, svg: SVGSVGElement) => {
    if (!onNavigate) return;
    const point = imagePointFromClientPoint(clientX, clientY, svg);
    if (point) onNavigate(point.x, point.y);
  };

  const renderCrosshair = () => {
    const crossX = crossV ? clampFloat(crossV.pos, 0, Math.max(0, imageWidth - 1)) : 0;
    const crossY = crossH ? clampFloat(crossH.pos, 0, Math.max(0, imageHeight - 1)) : 0;
    return (
      <>
        {crossV && (
          <line
            x1={crossX}
            y1={0}
            x2={crossX}
            y2={imageHeight}
            stroke={crossV.color}
            {...screenStroke(SLICE_LINE_PX)}
            strokeLinecap="round"
            opacity={0.95}
          />
        )}
        {crossH && (
          <line
            x1={0}
            y1={crossY}
            x2={imageWidth}
            y2={crossY}
            stroke={crossH.color}
            {...screenStroke(SLICE_LINE_PX)}
            strokeLinecap="round"
            opacity={0.95}
          />
        )}
        {crossV && crossH && (
          <>
            <ScreenDot x={crossX} y={crossY} diameterPx={SLICE_CROSS_DOT_PX + 2} color="rgba(15,23,42,0.72)" />
            <ScreenDot x={crossX} y={crossY} diameterPx={SLICE_CROSS_DOT_PX} color="rgba(255,255,255,0.82)" />
          </>
        )}
      </>
    );
  };

  const renderMeasurement = () => {
    if (!measurement) return null;

    const { start, end } = measurement;
    const distance = Math.hypot(
      (end.x - start.x) * measurementScaleX,
      (end.y - start.y) * measurementScaleY,
    );
    // Image units per screen pixel (the view keeps its aspect: the larger ratio is the one shown)
    const unitsPerPx = svgScreenSize
      ? Math.max(viewportWidth / svgScreenSize.width, viewportHeight / svgScreenSize.height)
      : Math.min(viewportWidth, viewportHeight) / 400;
    const fontSize = MEASUREMENT_LABEL_PX * unitsPerPx;
    // The text stands beside the line, never on it: moved off its middle at a right angle
    const lineX = end.x - start.x;
    const lineY = end.y - start.y;
    const lineLength = Math.hypot(lineX, lineY);
    let normalX = lineLength > 0 ? -lineY / lineLength : 0;
    let normalY = lineLength > 0 ? lineX / lineLength : -1;
    if (normalY > 0 || (normalY === 0 && normalX > 0)) {
      normalX = -normalX;
      normalY = -normalY;
    }
    const offset = (MEASUREMENT_LABEL_GAP_PX + MEASUREMENT_LABEL_PX / 2) * unitsPerPx;
    const midX = (start.x + end.x) / 2 + normalX * offset;
    const midY = (start.y + end.y) / 2 + normalY * offset;

    return (
      <g pointerEvents="none">
        <line
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          stroke="#fbbf24"
          {...screenStroke(MEASUREMENT_LINE_PX)}
          strokeLinecap="round"
        />
        {[start, end].map((point, index) => (
          <g key={index}>
            <ScreenDot x={point.x} y={point.y} diameterPx={MEASUREMENT_DOT_PX + 2} color="#111827" />
            <ScreenDot x={point.x} y={point.y} diameterPx={MEASUREMENT_DOT_PX} color="#fbbf24" />
          </g>
        ))}
        <text
          x={midX}
          y={midY}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#fef3c7"
          stroke="rgba(17,24,39,0.92)"
          strokeWidth={fontSize * 0.22}
          strokeLinejoin="round"
          paintOrder="stroke"
          fontSize={fontSize}
          fontWeight={600}
          transform={rotate90 ? `rotate(-90 ${midX} ${midY})` : undefined}
        >
          {distance.toFixed(1)} {measurementUnit}
        </text>
      </g>
    );
  };

  const renderContent = () => {
    if (loading && !imageUrl) {
      return (
        <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
          <CircularProgress size={16} />
          <Typography variant="caption">Loading…</Typography>
        </Box>
      );
    }

    if (error && !imageUrl) {
      return (
        <Typography variant="caption" color="error" sx={{ textAlign: "center", px: 1 }}>
          {error}
        </Typography>
      );
    }

    if (!imageUrl) {
      return (
        <Typography variant="caption" color="text.secondary">
          Waiting for image…
        </Typography>
      );
    }

    return (
      <svg
        ref={svgRef}
        role="application"
        aria-label={`${label} slice view`}
        aria-valuetext={`${currentSlice + 1} of ${maxSlice + 1}`}
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
        tabIndex={0}
        viewBox={`${viewportX} ${viewportY} ${viewportWidth} ${viewportHeight}`}
        preserveAspectRatio="xMidYMid meet"
        style={{ width: "100%", height: "100%", display: "block", cursor: "crosshair", touchAction: "none", outline: "none" }}
        onPointerDown={(event) => {
          const panRequested = event.button === 1 || (event.button === 0 && (event.ctrlKey || event.metaKey));
          if (panRequested && onViewportPan) {
            event.preventDefault();
            event.currentTarget.focus();
            panPointerRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
            event.currentTarget.setPointerCapture?.(event.pointerId);
            return;
          }

          if (event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();

          if (measurementMode) {
            const point = imagePointFromClientPoint(event.clientX, event.clientY, event.currentTarget);
            if (!point) return;
            measurementPointerRef.current = event.pointerId;
            event.currentTarget.setPointerCapture?.(event.pointerId);
            setMeasurement({ start: point, end: point });
            return;
          }

          pointerDragRef.current = event.pointerId;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          onNavigationStart?.();
          navigateFromClientPoint(event.clientX, event.clientY, event.currentTarget);
        }}
        onPointerMove={(event) => {
          if (panPointerRef.current && panPointerRef.current.pointerId === event.pointerId) {
            event.preventDefault();
            const previous = panPointerRef.current;
            panPointerRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
            panViewportFromClientDelta(event.clientX - previous.clientX, event.clientY - previous.clientY, event.currentTarget);
            return;
          }

          if (measurementPointerRef.current === event.pointerId) {
            event.preventDefault();
            const point = imagePointFromClientPoint(event.clientX, event.clientY, event.currentTarget);
            if (point) setMeasurement((current) => current ? { ...current, end: point } : null);
            return;
          }

          if (pointerDragRef.current !== event.pointerId) return;
          event.preventDefault();
          navigateFromClientPoint(event.clientX, event.clientY, event.currentTarget);
        }}
        onPointerUp={(event) => {
          if (panPointerRef.current && panPointerRef.current.pointerId === event.pointerId) {
            event.preventDefault();
            panPointerRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
            return;
          }

          if (measurementPointerRef.current === event.pointerId) {
            event.preventDefault();
            const point = imagePointFromClientPoint(event.clientX, event.clientY, event.currentTarget);
            if (point) setMeasurement((current) => current ? { ...current, end: point } : null);
            measurementPointerRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
            return;
          }

          if (pointerDragRef.current !== event.pointerId) return;
          event.preventDefault();
          navigateFromClientPoint(event.clientX, event.clientY, event.currentTarget);
          pointerDragRef.current = null;
          event.currentTarget.releasePointerCapture?.(event.pointerId);
          onNavigationEnd?.();
        }}
        onPointerCancel={(event) => {
          if (panPointerRef.current && panPointerRef.current.pointerId === event.pointerId) {
            panPointerRef.current = null;
            return;
          }

          if (measurementPointerRef.current === event.pointerId) {
            measurementPointerRef.current = null;
            return;
          }

          if (pointerDragRef.current !== event.pointerId) return;
          pointerDragRef.current = null;
          onNavigationEnd?.();
        }}
        onClick={(event) => {
          if (measurementMode || event.ctrlKey || event.metaKey) return;
          onNavigationStart?.();
          navigateFromClientPoint(event.clientX, event.clientY, event.currentTarget);
          onNavigationEnd?.();
        }}
        onDoubleClick={(event) => {
          event.preventDefault();
          if (measurementMode) return;
          onToggleFocus?.();
        }}
        onWheel={(event) => {
          if (!imageUrl || event.deltaY === 0) return;
          if ((event.ctrlKey || event.metaKey) && onViewportZoom) {
            event.currentTarget.focus();
            const point = imagePointFromClientPoint(event.clientX, event.clientY, event.currentTarget);
            if (!point) return;
            const anchorX = point.x / Math.max(1, imageWidth - 1);
            const anchorY = point.y / Math.max(1, imageHeight - 1);
            onViewportZoom(Math.exp(-event.deltaY * 0.002), anchorX, anchorY);
            return;
          }

          if (!onStepSlice) return;
          event.currentTarget.focus();
          onNavigationStart?.();
          onStepSlice((event.deltaY > 0 ? 1 : -1) * (event.shiftKey ? 10 : 1));
        }}
        onKeyDown={(event) => {
          if (!onStepSlice) return;
          const direction = event.key === "ArrowUp" || event.key === "ArrowRight" ? 1 : event.key === "ArrowDown" || event.key === "ArrowLeft" ? -1 : 0;
          if (!direction) return;
          event.preventDefault();
          onNavigationStart?.();
          onStepSlice(direction * (event.shiftKey ? 10 : 1));
        }}
      >
        {rotate90 ? (
          <g transform={`translate(${imageHeight}, 0) rotate(90)`}>
            <image
              href={imageUrl}
              x={0}
              y={0}
              width={imageWidth}
              height={imageHeight}
              preserveAspectRatio="none"
              style={{ filter: filterCss }}
            />
            {overlayUrl ? (
              <image
                href={overlayUrl}
                x={0}
                y={0}
                width={imageWidth}
                height={imageHeight}
                preserveAspectRatio="none"
              />
            ) : null}
            {renderCrosshair()}
            {renderMeasurement()}
          </g>
        ) : (
          <>
            <image
              href={imageUrl}
              x={0}
              y={0}
              width={imageWidth}
              height={imageHeight}
              preserveAspectRatio="none"
              style={{ filter: filterCss }}
            />
            {overlayUrl ? (
              <image
                href={overlayUrl}
                x={0}
                y={0}
                width={imageWidth}
                height={imageHeight}
                preserveAspectRatio="none"
              />
            ) : null}
            {renderCrosshair()}
            {renderMeasurement()}
          </>
        )}
      </svg>
    );
  };

  return (
    <Box
      sx={{
        gridColumn: gridArea.col,
        gridRow: gridArea.row,
        borderRadius: 1,
        border: "1px solid",
        borderColor: active ? labelDotColor : "divider",
        boxShadow: active ? `0 0 0 2px ${labelDotColor}26, inset 0 0 0 1px ${labelDotColor}66` : "none",
        bgcolor: "background.paper",
        position: "relative",
        minWidth: 0,
        minHeight: 0,
        overflow: "hidden",
        display: visible ? "flex" : "none",
        alignItems: "center",
        justifyContent: "center",
        transition: "border-color 120ms ease, box-shadow 120ms ease",
      }}
    >
      {renderContent()}

      <Tooltip title={focused ? "Restore 3 views (Esc)" : `Focus ${label} (double-click)`} placement="left">
        <IconButton
          size="small"
          aria-label={focused ? "Restore 3 views" : `Maximize ${label} view`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            onToggleFocus?.();
          }}
          sx={{
            position: "absolute",
            top: 6,
            right: 6,
            zIndex: 2,
            width: 26,
            height: 26,
            color: "common.white",
            bgcolor: "rgba(0,0,0,0.55)",
            backdropFilter: "blur(3px)",
            "&:hover": { bgcolor: "rgba(0,0,0,0.78)" },
          }}
        >
          {focused ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </IconButton>
      </Tooltip>

      <Box
        sx={{
          position: "absolute",
          top: 6,
          left: 6,
          px: 0.75,
          py: 0.25,
          borderRadius: 0.75,
          bgcolor: "rgba(0,0,0,0.55)",
          color: "common.white",
          pointerEvents: "none",
          display: "inline-flex",
          alignItems: "center",
          gap: 0.6,
        }}
      >
        {labelDotColor && (
          <Box
            sx={{
              width: 7,
              height: 7,
              borderRadius: "50%",
              bgcolor: labelDotColor,
              flexShrink: 0,
              boxShadow: "0 0 0 1px rgba(255,255,255,0.35)",
            }}
          />
        )}
        <Typography variant="caption" sx={{ color: "inherit", lineHeight: 1.2 }}>
          {label}
        </Typography>
        <Typography variant="caption" sx={{ color: "rgba(255,255,255,0.78)", lineHeight: 1.2, fontVariantNumeric: "tabular-nums" }}>
          {currentSlice + 1}/{maxSlice + 1}
        </Typography>
      </Box>

      {error && imageUrl && (
        <Box
          sx={{
            position: "absolute",
            bottom: 6,
            left: 6,
            right: 6,
            px: 0.75,
            py: 0.5,
            borderRadius: 0.75,
            bgcolor: "rgba(239,68,68,0.12)",
            border: "1px solid rgba(239,68,68,0.35)",
            backdropFilter: "blur(2px)",
          }}
        >
          <Typography variant="caption" color="error" noWrap>
            {error}
          </Typography>
        </Box>
      )}
    </Box>
  );
}

async function decodeSliceObjectUrl(
  url: string | null | undefined,
): Promise<void> {
  if (!url || typeof Image === "undefined") return;

  const image = new Image();
  image.src = url;

  if (typeof image.decode !== "function") return;

  try {
    await image.decode();
  } catch {
    // The browser can still try to display the image normally.
  }
}

/**
 * Builds the "Volume overlay" slice composite as an object URL, off the
 * synchronous render path. The pixel-compositing + canvas.toBlob() encode
 * both run in an effect (after paint) instead of inside a useMemo (which
 * ran during render and blocked it) -- see buildVolumeSliceOverlayObjectUrl
 * in volume-color-utils.ts for the async toBlob() encode itself.
 */
function useSliceOverlayObjectUrl(
  enabled: boolean,
  data: VolumeRenderData | null,
  regions: VolumeRegionLabels | null | undefined,
  axis: "x" | "y" | "z",
  sourceIndex: number,
  sourceDims: { x: number; y: number; z: number },
  colorMode: VolumeColorMode,
  level: number,
  opacity: number,
  colormap: string,
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const reqId = ++reqIdRef.current;

    if (!enabled || !data) {
      const previous = urlRef.current;
      urlRef.current = null;
      setUrl(null);
      if (previous) URL.revokeObjectURL(previous);
      return;
    }

    let cancelled = false;

    buildVolumeSliceOverlayObjectUrl({
      data,
      regions,
      axis,
      sourceIndex,
      sourceDims,
      colorMode,
      level,
      opacity,
      colormap,
    }).then((nextUrl) => {
      if (cancelled || reqIdRef.current !== reqId) {
        if (nextUrl) URL.revokeObjectURL(nextUrl);
        return;
      }

      const previous = urlRef.current;
      urlRef.current = nextUrl;
      setUrl(nextUrl);
      if (previous) URL.revokeObjectURL(previous);
    });

    return () => {
      cancelled = true;
    };
  }, [
    enabled,
    data,
    regions,
    axis,
    sourceIndex,
    sourceDims,
    colorMode,
    level,
    opacity,
    colormap,
  ]);

  useEffect(() => {
    return () => {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, []);

  return url;
}

function useVolumeSliceImage({
  enabled,
  svc,
  projectId,
  protocolId,
  outputName,
  volumeId,
  axis,
  sliceIndex,
  maxSlice,
  colormap,
  reloadKey,
  requestOptions,
  cacheRef,
}: {
  enabled: boolean;
  svc: any;
  projectId: string | number;
  protocolId: string | number;
  outputName: string;
  volumeId: string | number | null;
  axis: "x" | "y" | "z";
  sliceIndex: number | null;
  maxSlice: number;
  colormap: string;
  reloadKey?: number;
  requestOptions?: {
    thumb?: number;
    format?: "png" | "webp" | "jpeg";
    fast?: boolean;
    quality?: number;
    windowMin?: number;
    windowMax?: number;
  };
  cacheRef: React.MutableRefObject<SliceImageCache>;
}): SliceImageState {
  const [shown, setShown] = useState<{ url: string | null; volumeId: string | number | null }>({ url: null, volumeId: null });
  const url = shown.url;
  const setUrl = (next: string | null, ofVolume: string | number | null) => setShown({ url: next, volumeId: ofVolume });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const pendingJobRef = useRef<{
    requestKey: string;
    cacheKey: string;
    sliceIndex: number;
    volumeId: string | number;
  } | null>(null);

  const requestKeyRef = useRef<string | null>(null);
  const runNextRef = useRef<(() => void) | null>(null);

  const prefetchAbortRef = useRef<AbortController | null>(null);
  const prefetchTimerRef = useRef<number | null>(null);

  runNextRef.current = () => {
    if (inFlightRef.current) return;

    const job = pendingJobRef.current;
    if (!job) {
      setLoading(false);
      return;
    }

    pendingJobRef.current = null;
    inFlightRef.current = true;

    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setError(null);

    (async () => {
      try {
        const result = await svc.fetchVolumeSliceObjectUrl(
          projectId,
          protocolId,
          outputName,
          volumeId,
          job.sliceIndex,
          {
            axis,
            cmap: colormap,
            thumb: requestOptions?.thumb,
            format: requestOptions?.format,
            fast: requestOptions?.fast,
            quality: requestOptions?.quality,
            signal: controller.signal,
            windowMin: requestOptions?.windowMin,
            windowMax: requestOptions?.windowMax,
          },
        );

        if (
          controller.signal.aborted ||
          requestKeyRef.current !== job.requestKey
        ) {
          result?.revoke?.();
          return;
        }

        await decodeSliceObjectUrl(result?.url);

        if (
          controller.signal.aborted ||
          requestKeyRef.current !== job.requestKey
        ) {
          result?.revoke?.();
          return;
        }

        const cachedAfterFetch = touchCachedEntry(cacheRef.current, job.cacheKey);

        if (cachedAfterFetch) {
          result?.revoke?.();
          setUrl(cachedAfterFetch.url, job.volumeId);
        } else if (result?.url && result?.revoke) {
          storeCachedEntry(
            cacheRef.current,
            job.cacheKey,
            { url: result.url, revoke: result.revoke },
            SLICE_IMAGE_CACHE_MAX_ITEMS,
          );
          setUrl(result.url, job.volumeId);
        } else {
          setUrl(result?.url ?? null, job.volumeId);
        }
      } catch (e: any) {
        if (
          controller.signal.aborted ||
          requestKeyRef.current !== job.requestKey
        ) {
          return;
        }

        setError(e?.message || `Failed to load ${axis.toUpperCase()} slice`);
      } finally {
        if (controllerRef.current !== controller) {
          return;
        }

        controllerRef.current = null;
        inFlightRef.current = false;

        if (pendingJobRef.current) {
          runNextRef.current?.();
        } else {
          setLoading(false);
        }
      }
    })();
  };

  useEffect(() => {
    if (!enabled || volumeId == null || sliceIndex == null) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      pendingJobRef.current = null;
      inFlightRef.current = false;
      requestKeyRef.current = null;
      setLoading(false);
      setError(null);
      return;
    }

    const clampedIndex = Math.max(0, Math.min(sliceIndex, maxSlice));
    const requestKey = [
      projectId,
      protocolId,
      outputName,
      volumeId,
      axis,
      colormap,
      reloadKey ?? "",
      requestOptions?.thumb ?? "",
      requestOptions?.format ?? "",
      requestOptions?.fast ?? "",
      requestOptions?.quality ?? "",
      requestOptions?.windowMin ?? "",
      requestOptions?.windowMax ?? "",
    ].map(String).join("|");

    // Do not include sliceIndex in requestKey.
    // While scrubbing, completed intermediate slices are intentionally displayed.
    // Only the latest pending index is kept, so visual continuity is preserved
    // without building an unbounded request queue.

    if (requestKeyRef.current !== requestKey) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      pendingJobRef.current = null;
      inFlightRef.current = false;
      requestKeyRef.current = requestKey;
    }

    const cacheKey = `${requestKey}|${clampedIndex}`;
    const cached = touchCachedEntry(cacheRef.current, cacheKey);

    if (cached) {
      controllerRef.current?.abort();
      controllerRef.current = null;
      pendingJobRef.current = null;
      inFlightRef.current = false;
      setUrl(cached.url, volumeId);
      setError(null);
      setLoading(false);
      return;
    }

    pendingJobRef.current = {
      requestKey,
      cacheKey,
      sliceIndex: clampedIndex,
      volumeId,
    };

    runNextRef.current?.();
  }, [
    enabled,
    svc,
    projectId,
    protocolId,
    outputName,
    volumeId,
    axis,
    sliceIndex,
    maxSlice,
    colormap,
    reloadKey,
    requestOptions?.thumb,
    requestOptions?.format,
    requestOptions?.fast,
    requestOptions?.quality,
    requestOptions?.windowMin,
    requestOptions?.windowMax,
    cacheRef,
  ]);

  // neighborSlicePrefetch -- warms cacheRef with the slices just ahead of /
  // behind the current one on this same axis, so pausing on a slice that
  // was already passed through while scrubbing shows instantly instead of
  // a real "Loading..." round trip. Debounced and coalesced into a single
  // batch request; never touches url/loading/error state directly.
  useEffect(() => {
    if (prefetchTimerRef.current != null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }

    if (!enabled || volumeId == null || sliceIndex == null) {
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = null;
      return;
    }

    if (typeof svc?.fetchVolumeSlicesBatch !== "function") return;

    const clampedIndex = Math.max(0, Math.min(sliceIndex, maxSlice));

    const requestKey = [
      projectId,
      protocolId,
      outputName,
      volumeId,
      axis,
      colormap,
      reloadKey ?? "",
      requestOptions?.thumb ?? "",
      requestOptions?.format ?? "",
      requestOptions?.fast ?? "",
      requestOptions?.quality ?? "",
      requestOptions?.windowMin ?? "",
      requestOptions?.windowMax ?? "",
    ].map(String).join("|");

    prefetchTimerRef.current = window.setTimeout(() => {
      prefetchTimerRef.current = null;

      const candidates = Array.from(
        new Set(
          SLICE_NEIGHBOR_PREFETCH_OFFSETS
            .map((offset) => clampedIndex + offset)
            .filter((index) => index >= 0 && index <= maxSlice && index !== clampedIndex),
        ),
      );

      const missing = candidates.filter(
        (index) => !cacheRef.current.has(`${requestKey}|${index}`),
      );

      if (!missing.length) return;

      prefetchAbortRef.current?.abort();
      const controller = new AbortController();
      prefetchAbortRef.current = controller;

      svc
        .fetchVolumeSlicesBatch(projectId, protocolId, outputName, volumeId, {
          items: missing.map((index) => ({ axis, index })),
          cmap: colormap,
          windowMin: requestOptions?.windowMin,
          windowMax: requestOptions?.windowMax,
          format: requestOptions?.format,
          thumb: requestOptions?.thumb,
          fast: requestOptions?.fast,
          quality: requestOptions?.quality,
          signal: controller.signal,
        })
        .then((result: any) => {
          if (controller.signal.aborted) return;

          for (const item of result?.items ?? []) {
            if (!item?.dataUrl) continue;

            const itemCacheKey = `${requestKey}|${item.index}`;
            if (cacheRef.current.has(itemCacheKey)) continue;

            storeCachedEntry(
              cacheRef.current,
              itemCacheKey,
              { url: item.dataUrl, revoke: () => {} },
              SLICE_IMAGE_CACHE_MAX_ITEMS,
            );
          }
        })
        .catch(() => {
          // Background prefetch errors are non-fatal -- the main fetch
          // path will simply do a real request if the user lands here.
        });
    }, SLICE_NEIGHBOR_PREFETCH_DEBOUNCE_MS);

    return () => {
      if (prefetchTimerRef.current != null) {
        window.clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = null;
      }
    };
  }, [
    enabled,
    svc,
    projectId,
    protocolId,
    outputName,
    volumeId,
    axis,
    sliceIndex,
    maxSlice,
    colormap,
    reloadKey,
    requestOptions?.thumb,
    requestOptions?.format,
    requestOptions?.fast,
    requestOptions?.quality,
    requestOptions?.windowMin,
    requestOptions?.windowMax,
    cacheRef,
  ]);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      pendingJobRef.current = null;
      prefetchAbortRef.current?.abort();
      prefetchAbortRef.current = null;
      if (prefetchTimerRef.current != null) {
        window.clearTimeout(prefetchTimerRef.current);
        prefetchTimerRef.current = null;
      }
    };
  }, []);

  const effectiveLoading =
    loading ||
    (
      enabled &&
      volumeId != null &&
      sliceIndex != null &&
      !url &&
      !error
    );

  return { url, urlVolumeId: shown.volumeId, loading: effectiveLoading, error };
}

/**
 * Throttle a value so it only updates at most once every `intervalMs` milliseconds.
 * Unlike debounce, this still updates while the user is moving the slider.
 */
function useThrottledValue<T>(value: T, intervalMs: number): T {
  const [throttled, setThrottled] = useState<T>(value);
  const lastExecutedRef = useRef<number>(0);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const now = Date.now();
    const elapsed = now - lastExecutedRef.current;

    if (elapsed >= intervalMs) {
      // Enough time passed: update immediately.
      lastExecutedRef.current = now;
      setThrottled(value);
      if (timeoutRef.current != null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    } else {
      // Not enough time: schedule a trailing update.
      const remaining = intervalMs - elapsed;
      if (timeoutRef.current != null) {
        window.clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = window.setTimeout(() => {
        lastExecutedRef.current = Date.now();
        setThrottled(value);
        timeoutRef.current = null;
      }, remaining);
    }

    return () => {
      if (timeoutRef.current != null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, [value, intervalMs]);

  return throttled;
}

function SlicesCanvas({
  url,
  overlayUrl,
  containerW,
  containerH,
  scale,
  pan,
  interp,
  sharpen,
  brightness,
  contrast,
  onNaturalSize,
}: {
  url: string;
  overlayUrl?: string | null;
  containerW: number;
  containerH: number;
  scale: number;
  pan: { x: number; y: number };
  interp: Interp2d;
  sharpen: boolean;
  brightness: number;
  contrast: number;
  onNaturalSize: (w: number, h: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const overlayRef =
    useRef<HTMLImageElement | null>(null);
  const processedRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      onNaturalSize(img.naturalWidth, img.naturalHeight);
      prepareProcessed(img, sharpen, processedRef);
      scheduleDraw();
    };
    img.src = url;
  }, [url]);

  useEffect(() => {
    if (!overlayUrl) {
      overlayRef.current = null;
      scheduleDraw();
      return;
    }

    const overlay = new Image();

    overlay.onload = () => {
      overlayRef.current = overlay;
      scheduleDraw();
    };

    overlay.src = overlayUrl;

    return () => {
      if (overlayRef.current === overlay) {
        overlayRef.current = null;
      }
    };
  }, [overlayUrl]);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    prepareProcessed(img, sharpen, processedRef);
    scheduleDraw();
  }, [sharpen]);

  useEffect(() => {
    scheduleDraw();
  }, [containerW, containerH, scale, pan.x, pan.y, interp, brightness, contrast]);

  const scheduleDraw = () => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(draw);
  };

  const draw = () => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;

    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, containerW);
    const h = Math.max(1, containerH);

    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (interp === "nearest") {
      ctx.imageSmoothingEnabled = false;
    } else {
      ctx.imageSmoothingEnabled = true;
      (ctx as any).imageSmoothingQuality =
        interp === "high" ? "high" : "medium";
    }

    const src = sharpen && processedRef.current ? processedRef.current : img;

    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;

    const cx = w / 2 + pan.x;
    const cy = h / 2 + pan.y;
    const x0 = cx - drawW / 2;
    const y0 = cy - drawH / 2;

    const b = 1 + brightness;
    const c = contrast;

    ctx.filter = `brightness(${b}) contrast(${c})`;
    ctx.globalAlpha = 1;
    ctx.drawImage(src, x0, y0, drawW, drawH);
    ctx.filter = "none";

    const overlay = overlayRef.current;

    if (overlay) {
      ctx.globalAlpha = 1;
      ctx.drawImage(
        overlay,
        x0,
        y0,
        drawW,
        drawH,
      );
    }
  };

  return (
    <canvas
      ref={canvasRef}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
      }}
    />
  );
}

function prepareProcessed(
  img: HTMLImageElement,
  sharpen: boolean,
  processedRef: React.MutableRefObject<HTMLCanvasElement | null>,
) {
  if (!sharpen) {
    processedRef.current = null;
    return;
  }

  const off = document.createElement("canvas");
  off.width = img.naturalWidth;
  off.height = img.naturalHeight;
  const ctx = off.getContext("2d");
  if (!ctx) {
    processedRef.current = null;
    return;
  }
  ctx.drawImage(img, 0, 0);
  const id = ctx.getImageData(0, 0, off.width, off.height);
  const out = sharpenImageData(id);
  ctx.putImageData(out, 0, 0);
  processedRef.current = off;
}

function sharpenImageData(src: ImageData): ImageData {
  const { width, height, data } = src;
  const out = new ImageData(width, height);
  const dst = out.data;

  const k = [0, -1, 0, -1, 5, -1, 0, -1, 0];
  const idx = (x: number, y: number) => (y * width + x) * 4;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      let ki = 0;

      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++, ki++) {
          const xx = Math.max(0, Math.min(width - 1, x + i));
          const yy = Math.max(0, Math.min(height - 1, y + j));
          const p = idx(xx, yy);
          const w = k[ki];
          r += data[p] * w;
          g += data[p + 1] * w;
          b += data[p + 2] * w;
          a += data[p + 3] * w;
        }
      }

      const o = idx(x, y);
      dst[o] = clampByte(r);
      dst[o + 1] = clampByte(g);
      dst[o + 2] = clampByte(b);
      dst[o + 3] = clampByte(a);
    }
  }
  return out;
}

function clampByte(v: number) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function SlicesStatusBar({
  axis,
  sliceIndex,
  maxSlice,
  zoomMul,
  colormap,
  interp,
  sharpen,
  brightness,
  contrast,
}: {
  axis: "x" | "y" | "z";
  sliceIndex: number;
  maxSlice: number;
  zoomMul: number;
  colormap: string;
  interp: Interp2d;
  sharpen: boolean;
  brightness: number;
  contrast: number;
}) {
  const bPct = Math.round((1 + brightness) * 100);
  const cPct = Math.round(contrast * 100);

  return (
    <Box
      sx={{
        position: "absolute",
        bottom: 8,
        right: 8,
        bgcolor: "rgba(0,0,0,0.55)",
        color: "white",
        px: 1,
        py: 0.5,
        borderRadius: 1,
        fontSize: 12,
        display: "flex",
        gap: 1.0,
        alignItems: "center",
        pointerEvents: "none",
        flexWrap: "wrap",
        maxWidth: "90%",
      }}
    >
      <Typography variant="caption" sx={{ color: "inherit" }}>
        {axis.toUpperCase()} {sliceIndex + 1}/{maxSlice + 1}
      </Typography>
      <Typography variant="caption" sx={{ color: "inherit" }}>
        {Math.round(zoomMul * 100)}%
      </Typography>
      <Typography variant="caption" sx={{ color: "inherit" }}>
        {colormap}
      </Typography>
      <Typography variant="caption" sx={{ color: "inherit" }}>
        {interp}
      </Typography>
      {sharpen && (
        <Typography variant="caption" sx={{ color: "inherit" }}>
          sharpen
        </Typography>
      )}
      <Typography variant="caption" sx={{ color: "inherit" }}>
        b {bPct}%
      </Typography>
      <Typography variant="caption" sx={{ color: "inherit" }}>
        c {cPct}%
      </Typography>
    </Box>
  );
}

function SectionTitle({ title }: { title: string }) {
  return (
    <Typography
      variant="caption"
      color="text.secondary"
      sx={{ fontWeight: 700 }}
    >
      {title}
    </Typography>
  );
}

/** What the part of the model to move is, as chosen in the controls (residue numbers as typed). */
type AtomicPartChoice = {
  kind: "model" | "chain" | "residues" | "hinge";
  chain: number;
  first: string;
  last: string;
  hinge: string;
  side: "after" | "before";
};

const DEFAULT_ATOMIC_PART_CHOICE: AtomicPartChoice = { kind: "model", chain: 0, first: "", last: "", hinge: "", side: "after" };

function residueNumber(text: string): number | null {
  const value = Number(text.trim());
  return text.trim() !== "" && Number.isInteger(value) ? value : null;
}

/** The part the choice names, or null while it is not complete (an empty or reversed range). */
function atomicPartFromChoice(choice: AtomicPartChoice): AtomicMovePart | null {
  if (choice.kind === "model") return { kind: "model" };
  if (choice.kind === "chain") return { kind: "chain", chain: choice.chain };
  if (choice.kind === "residues") {
    const first = residueNumber(choice.first);
    const last = residueNumber(choice.last);
    return first != null && last != null && first <= last ? { kind: "residues", chain: choice.chain, first, last } : null;
  }
  const hinge = residueNumber(choice.hinge);
  return hinge != null ? { kind: "hinge", chain: choice.chain, hinge, side: choice.side } : null;
}

/** The first and last residue numbers of a chain. */
function chainResidueRange(data: AtomicModelForMap, chain: number): [number, number] | null {
  let first = Infinity;
  let last = -Infinity;
  for (let atom = 0; atom < data.chainIndex.length; atom++) {
    if (Number(data.chainIndex[atom]) !== chain) continue;
    const residue = Number(data.residueNumbers[atom]);
    if (!Number.isFinite(residue)) continue;
    first = Math.min(first, residue);
    last = Math.max(last, residue);
  }
  return Number.isFinite(first) ? [first, last] : null;
}

/** The part (chain by name) as the API takes it. */
function atomicPartRef(part: AtomicMovePart, chains: string[]): AtomicModelPartRef {
  if (part.kind === "model") return {};
  const chain = chains[part.chain] ?? String(part.chain);
  if (part.kind === "chain") return { chain };
  if (part.kind === "residues") return { chain, first: part.first, last: part.last };
  return { chain, hinge: part.hinge, side: part.side };
}

/** What the API is sent: the moves made, in order, each with the part it moved (chains by name). */
function atomicFitRequest(steps: AtomicMoveStep[], chains: string[]): AtomicModelMove {
  return {
    rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    translation: [0, 0, 0],
    steps: steps.map(({ part, move }) => ({
      ...(part.kind === "model" ? {} : { chain: chains[part.chain] ?? String(part.chain) }),
      ...(part.kind === "residues" ? { first: part.first, last: part.last } : {}),
      ...(part.kind === "hinge" ? { hinge: part.hinge, side: part.side } : {}),
      rotation: move.rotation,
      translation: move.translation,
    })),
  };
}

function atomicModelKey(model: { protocolId: string; outputName: string; itemId?: string | null }): string {
  return `${model.protocolId}|${model.outputName}|${model.itemId ?? ""}`;
}

// Which atomic model is drawn over the map, and how
function AtomicModelControls({
  models,
  modelsError,
  modelKey,
  onModelChange,
  data,
  loading,
  error,
  style,
  onStyleChange,
  onHelp,
  moveEnabled,
  onMoveEnabledChange,
  moved,
  partChoice,
  onPartChoiceChange,
  partValid,
  joins,
  canUndo,
  onUndo,
  onReset,
  canSave,
  saving,
  saveMessage,
  onSave,
  canFit,
  fitting,
  onFit,
}: {
  models: ProjectAtomicModel[] | null;
  modelsError: string | null;
  modelKey: string;
  onModelChange: (key: string) => void;
  data: AtomicModelForMap | null;
  loading: boolean;
  error: string | null;
  style: { representation: "backbone" | "sticks"; colorBy: "chain" | "element" | "bfactor" };
  onStyleChange: (style: { representation: "backbone" | "sticks"; colorBy: "chain" | "element" | "bfactor" }) => void;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
  moveEnabled: boolean;
  onMoveEnabledChange: (enabled: boolean) => void;
  moved: boolean;
  partChoice: AtomicPartChoice;
  onPartChoiceChange: (choice: AtomicPartChoice) => void;
  partValid: boolean;
  joins: { from: number; to: number; distance: number }[];
  canUndo: boolean;
  onUndo: () => void;
  onReset: () => void;
  canSave: boolean;
  saving: boolean;
  saveMessage: { text: string; error: boolean } | null;
  onSave: (name: string) => void;
  canFit: boolean;
  fitting: boolean;
  onFit: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const [fitName, setFitName] = useState("fitted model");
  const notes: string[] = [];
  if (modelsError) notes.push(modelsError);
  else if (error) notes.push(error);
  else if (loading) notes.push("Reading the atomic model…");
  else if (modelKey && data) {
    const chains = data.chains.length;
    notes.push(
      `${data.atomCount.toLocaleString("en-US")} atoms in ${chains} chain${chains === 1 ? "" : "s"}` +
        (data.modelCount > 1 ? `; the first of ${data.modelCount} models is shown.` : "."),
    );
    if (style.representation === "sticks" && (data.bondsOmitted || data.bonds.length / 2 > MAX_DRAWN_BONDS)) {
      notes.push("This model is too large to draw every bond: its backbone is shown.");
    }
    if (data.insideFraction < 0.5) {
      notes.push(
        `Only ${Math.round(data.insideFraction * 100)}% of the atoms fall inside the box of the map: ` +
          (data.originStored ? "the model may not be fitted to this map." : "the map has no origin stored; the model may be shifted."),
      );
    }
  }

  return (
    <>
      <ParamRow
        label="Model"
        helpKey="atomicModel3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={modelKey}
            disabled={!models || models.length === 0}
            onChange={(event) => onModelChange(event.target.value)}
            SelectProps={{
              displayEmpty: true,
              MenuProps: { disablePortal: true },
              SelectDisplayProps: { "aria-label": "Atomic model" } as React.HTMLAttributes<HTMLDivElement>,
            }}
          >
            <MenuItem value="">{models ? "Hidden" : "Loading…"}</MenuItem>
            {(models ?? []).map((item) => (
              <MenuItem key={atomicModelKey(item)} value={atomicModelKey(item)}>
                {`${item.protocolLabel} (#${item.protocolId}) · ${item.fileName || item.outputName}`}
              </MenuItem>
            ))}
          </TextField>
        }
      />
      {modelKey && data && (
        <>
          <ParamRow
            label="Show"
            helpKey="atomicRepresentation3d"
            onHelp={onHelp}
            control={
              <ToggleButtonGroup
                size="small"
                exclusive
                value={style.representation}
                onChange={(_, value) => value && onStyleChange({ ...style, representation: value })}
              >
                <ToggleButton value="backbone">backbone</ToggleButton>
                <ToggleButton value="sticks">sticks</ToggleButton>
              </ToggleButtonGroup>
            }
          />
          <ParamRow
            label="Model color"
            helpKey="atomicColor3d"
            onHelp={onHelp}
            control={
              <TextField
                size="small"
                select
                value={style.colorBy}
                onChange={(event) =>
                  onStyleChange({ ...style, colorBy: event.target.value as "chain" | "element" | "bfactor" })
                }
                SelectProps={{
                  MenuProps: { disablePortal: true },
                  SelectDisplayProps: { "aria-label": "Atomic model color" } as React.HTMLAttributes<HTMLDivElement>,
                }}
              >
                <MenuItem value="chain">Chain</MenuItem>
                <MenuItem value="element">Element</MenuItem>
                <MenuItem value="bfactor">B-factor</MenuItem>
              </TextField>
            }
          />
          {style.colorBy === "bfactor" && <AtomicBFactorLegend model={data} />}
          <ParamRow
            label="Move by hand"
            helpKey="atomicMove3d"
            onHelp={onHelp}
            control={
              <Switch
                size="small"
                checked={moveEnabled}
                onChange={(event) => onMoveEnabledChange(event.target.checked)}
                slotProps={{ input: { "aria-label": "Move the atomic model" } }}
              />
            }
          />
          {moveEnabled && (
            <AtomicPartControls data={data} choice={partChoice} onChange={onPartChoiceChange} onHelp={onHelp} />
          )}
          {moveEnabled && (
            <Typography variant="body2" color={partValid ? "text.secondary" : "error"} sx={{ fontSize: 13.5 }}>
              {!partValid
                ? partChoice.kind === "hinge"
                  ? "Type the number of the hinge residue."
                  : "Type the first and last residues (the first not after the last)."
                : partChoice.kind === "hinge"
                  ? `The part of chain ${data.chains[partChoice.chain] ?? ""} ${partChoice.side} residue ${partChoice.hinge} is shown solid, the rest faded; ` +
                    "drag in the view to turn it about the yellow ball."
                  : partChoice.kind === "model"
                    ? "Drag in the view to turn the model, shift + drag to shift it."
                    : "The part that will move is shown solid, the rest faded; drag in the view to turn it, shift + drag to shift it."}
            </Typography>
          )}
          {moveEnabled && joins.length > 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
              {"Joins with the rest of the chain: " +
                joins.map((join) => `${join.from}–${join.to} ${join.distance.toFixed(2)} Å`).join(", ") +
                " (a peptide bond is 1.33 Å)."}
            </Typography>
          )}
          {(moveEnabled || moved) && (
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {moveEnabled && (
                <Button
                  size="small"
                  variant="outlined"
                  disabled={!canFit || fitting || saving}
                  onClick={onFit}
                  sx={{ fontSize: 13.5, textTransform: "none" }}
                >
                  {fitting ? "Fitting…" : "Fit to map"}
                </Button>
              )}
              <Button size="small" variant="outlined" disabled={!canUndo || saving} onClick={onUndo} sx={{ fontSize: 13.5, textTransform: "none" }}>
                Undo
              </Button>
              <Button size="small" variant="outlined" disabled={!moved || saving} onClick={onReset} sx={{ fontSize: 13.5, textTransform: "none" }}>
                Reset
              </Button>
              {canSave && (
                <Button
                  size="small"
                  variant="contained"
                  disabled={!moved || saving}
                  onClick={() => setNaming(true)}
                  sx={{ fontSize: 13.5, textTransform: "none" }}
                >
                  Save as new model…
                </Button>
              )}
            </Box>
          )}
          {naming && moved && (
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <TextField
                size="small"
                label="Name of the new run"
                value={fitName}
                onChange={(event) => setFitName(event.target.value)}
                slotProps={{
                  htmlInput: { maxLength: 200, "aria-label": "Name of the new run" },
                  input: { sx: { fontSize: 15.5 } },
                }}
              />
              <Box sx={{ display: "flex", gap: 1 }}>
                <Button
                  size="small"
                  variant="contained"
                  disabled={saving || !fitName.trim()}
                  onClick={() => {
                    onSave(fitName.trim());
                    setNaming(false);
                  }}
                  sx={{ fontSize: 13.5, textTransform: "none" }}
                >
                  {saving ? "Saving…" : "Save"}
                </Button>
                <Button size="small" onClick={() => setNaming(false)} sx={{ fontSize: 13.5, textTransform: "none" }}>
                  Cancel
                </Button>
              </Box>
            </Box>
          )}
          {saving && (
            <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
              Saving the moved model…
            </Typography>
          )}
          {saveMessage && (
            <Typography variant="body2" color={saveMessage.error ? "error" : "text.secondary"} sx={{ fontSize: 13.5 }}>
              {saveMessage.text}
            </Typography>
          )}
        </>
      )}
      {notes.map((note) => (
        <Typography key={note} variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
          {note}
        </Typography>
      ))}
    </>
  );
}

// Which aligned particles show their angular distribution around the map, and how long the spikes are
function AngularDistributionControls({
  sets,
  setsError,
  sourceKey,
  onSourceChange,
  distribution,
  loading,
  error,
  spikeLength,
  onSpikeLengthChange,
  onHelp,
}: {
  sets: ProjectionAlignedSet[] | null;
  setsError: string | null;
  sourceKey: string;
  onSourceChange: (key: string) => void;
  distribution: AngularDistribution | null;
  loading: boolean;
  error: string | null;
  spikeLength: number;
  onSpikeLengthChange: (value: number) => void;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
}) {
  let note: string | null = null;
  if (setsError) note = setsError;
  else if (error) note = error;
  else if (loading) note = "Counting the particles of each direction…";
  else if (sourceKey && distribution) {
    const covered = distribution.regionCount - distribution.emptyRegionCount;
    note =
      `${distribution.particleCount.toLocaleString("en-US")} particles seen from ${covered.toLocaleString("en-US")} of ` +
      `${distribution.regionCount.toLocaleString("en-US")} directions; at most ${distribution.maxCount.toLocaleString("en-US")} from one.`;
    if (distribution.skippedCount > 0) note += ` ${distribution.skippedCount.toLocaleString("en-US")} without an orientation.`;
  }

  return (
    <>
      <ParamRow
        label="Particles"
        helpKey="angularDistribution3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={sourceKey}
            disabled={!sets || sets.length === 0}
            onChange={(event) => onSourceChange(event.target.value)}
            SelectProps={{
              displayEmpty: true,
              MenuProps: { disablePortal: true },
              SelectDisplayProps: { "aria-label": "Angular distribution" } as React.HTMLAttributes<HTMLDivElement>,
            }}
          >
            <MenuItem value="">{sets ? "Hidden" : "Loading…"}</MenuItem>
            {(sets ?? []).map((item) => (
              <MenuItem key={`${item.protocolId}|${item.outputName}`} value={`${item.protocolId}|${item.outputName}`}>
                {`${item.protocolLabel} (#${item.protocolId}) · ${item.outputName}` +
                  (item.size ? ` · ${item.size.toLocaleString("en-US")}` : "")}
              </MenuItem>
            ))}
          </TextField>
        }
      />
      {sourceKey && distribution && (
        <ParamRow
          label="Spike length"
          helpKey="angularSpikeLength3d"
          onHelp={onHelp}
          control={
            <Slider
              size="small"
              min={0.1}
              max={1}
              step={0.05}
              value={spikeLength}
              onChange={(_, value) => onSpikeLengthChange(Array.isArray(value) ? value[0] : value)}
              aria-label="Spike length"
            />
          }
        />
      )}
      {note && (
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
          {note}
        </Typography>
      )}
    </>
  );
}

// Which map colors the surface by local resolution, and the resolutions of the first and last color
function ResolutionColorControls({
  outputs,
  outputsError,
  sourceKey,
  onSourceChange,
  meshRange,
  meshColored,
  limits,
  onLimitsChange,
  onHelp,
}: {
  outputs: ProjectVolumeOutput[] | null;
  outputsError: string | null;
  sourceKey: string;
  onSourceChange: (key: string) => void;
  meshRange: [number, number] | null;
  meshColored: boolean;
  limits: [number, number] | null;
  onLimitsChange: (limits: [number, number] | null) => void;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const shown = limits ?? meshRange;
  const setLimit = (index: 0 | 1, text: string) => {
    const value = Number(text);
    const base = limits ?? meshRange;
    if (!base || !Number.isFinite(value) || value <= 0) return;
    const next: [number, number] = [base[0], base[1]];
    next[index] = value;
    onLimitsChange(next);
  };
  let note: string | null = null;
  if (outputsError) note = outputsError;
  else if (outputs && !sourceKey) note = "Choose the local resolution map of this map.";
  else if (sourceKey && meshColored && !meshRange) note = "The chosen map has no resolution values on this surface.";

  return (
    <>
      <ParamRow
        label="Resolution map"
        helpKey="resolutionMap3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={sourceKey}
            disabled={!outputs || outputs.length === 0}
            onChange={(event) => onSourceChange(event.target.value)}
            SelectProps={{
              displayEmpty: true,
              MenuProps: { disablePortal: true },
              SelectDisplayProps: { "aria-label": "Resolution map" } as React.HTMLAttributes<HTMLDivElement>,
            }}
          >
            <MenuItem value="" disabled>{outputs ? "Choose a map" : "Loading…"}</MenuItem>
            {(outputs ?? []).map((item) => (
              <MenuItem key={`${item.protocolId}|${item.outputName}`} value={`${item.protocolId}|${item.outputName}`}>
                {`${item.protocolLabel} (#${item.protocolId}) · ${item.outputName}`}
              </MenuItem>
            ))}
          </TextField>
        }
      />
      {shown && (
        <ParamRow
          label="Range (Å)"
          helpKey="resolutionRange3d"
          onHelp={onHelp}
          control={
            <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
              <TextField
                size="small"
                type="number"
                value={Number(shown[0].toFixed(2))}
                onChange={(event) => setLimit(0, event.target.value)}
                inputProps={{ step: 0.1, min: 0, "aria-label": "Best resolution color (Å)" }}
              />
              <TextField
                size="small"
                type="number"
                value={Number(shown[1].toFixed(2))}
                onChange={(event) => setLimit(1, event.target.value)}
                inputProps={{ step: 0.1, min: 0, "aria-label": "Worst resolution color (Å)" }}
              />
            </Box>
          }
        />
      )}
      {limits && (
        <Button size="small" onClick={() => onLimitsChange(null)} sx={{ alignSelf: "flex-start", fontSize: 13.5 }}>
          Full range of the map
        </Button>
      )}
      {note && (
        <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
          {note}
        </Typography>
      )}
    </>
  );
}

// What the drag moves: the whole model, a chain, residues of a chain or the side of a hinge
function AtomicPartControls({
  data,
  choice,
  onChange,
  onHelp,
}: {
  data: AtomicModelForMap;
  choice: AtomicPartChoice;
  onChange: (choice: AtomicPartChoice) => void;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
}) {
  // A new chain or kind starts from the residues of the chain
  const withDefaults = (next: AtomicPartChoice): AtomicPartChoice => {
    const range = chainResidueRange(data, next.chain);
    if (!range) return next;
    return {
      ...next,
      first: String(range[0]),
      last: String(range[1]),
      hinge: String(Math.round((range[0] + range[1]) / 2)),
    };
  };
  const selectProps = (label: string) => ({
    MenuProps: { disablePortal: true },
    SelectDisplayProps: { "aria-label": label } as React.HTMLAttributes<HTMLDivElement>,
  });
  const numberField = (label: string, value: string, key: "first" | "last" | "hinge") => (
    <TextField
      size="small"
      value={value}
      onChange={(event) => onChange({ ...choice, [key]: event.target.value })}
      slotProps={{ htmlInput: { inputMode: "numeric", "aria-label": label }, input: { sx: { fontSize: 15.5 } } }}
      sx={{ width: 90 }}
    />
  );
  return (
    <>
      <ParamRow
        label="Move"
        helpKey="atomicMove3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={choice.kind}
            onChange={(event) => onChange(withDefaults({ ...choice, kind: event.target.value as AtomicPartChoice["kind"] }))}
            SelectProps={selectProps("Part of the model to move")}
          >
            <MenuItem value="model">Whole model</MenuItem>
            <MenuItem value="chain">One chain</MenuItem>
            <MenuItem value="residues">Residues of a chain</MenuItem>
            <MenuItem value="hinge">Hinge of a chain</MenuItem>
          </TextField>
        }
      />
      {choice.kind !== "model" && (
        <ParamRow
          label="Chain"
          helpKey="atomicMove3d"
          onHelp={onHelp}
          control={
            <TextField
              size="small"
              select
              value={String(choice.chain)}
              onChange={(event) => onChange(withDefaults({ ...choice, chain: Number(event.target.value) }))}
              SelectProps={selectProps("Chain to move")}
            >
              {data.chains.map((chain, index) => (
                <MenuItem key={`${chain}-${index}`} value={String(index)}>{`Chain ${chain}`}</MenuItem>
              ))}
            </TextField>
          }
        />
      )}
      {choice.kind === "residues" && (
        <ParamRow
          label="Residues"
          helpKey="atomicMove3d"
          onHelp={onHelp}
          control={
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
              {numberField("First residue", choice.first, "first")}
              <Typography sx={{ fontSize: 13.5 }}>to</Typography>
              {numberField("Last residue", choice.last, "last")}
            </Box>
          }
        />
      )}
      {choice.kind === "hinge" && (
        <>
          <ParamRow label="Hinge residue" helpKey="atomicMove3d" onHelp={onHelp} control={numberField("Hinge residue", choice.hinge, "hinge")} />
          <ParamRow
            label="Turns"
            helpKey="atomicMove3d"
            onHelp={onHelp}
            control={
              <ToggleButtonGroup
                size="small"
                exclusive
                value={choice.side}
                onChange={(_, value) => value && onChange({ ...choice, side: value })}
                aria-label="Side of the hinge that turns"
              >
                <ToggleButton value="after" sx={{ textTransform: "none", fontSize: 13.5 }}>after it</ToggleButton>
                <ToggleButton value="before" sx={{ textTransform: "none", fontSize: 13.5 }}>before it</ToggleButton>
              </ToggleButtonGroup>
            }
          />
        </>
      )}
    </>
  );
}

function ParamRow({
  label,
  helpKey,
  onHelp,
  control,
}: {
  label: string;
  helpKey: string;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
  control: React.ReactNode;
}) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "1fr 1.2fr",
        gap: 1,
        alignItems: "center",
      }}
    >
      <Box sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}>
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <IconButton size="small" onClick={onHelp(helpKey)}>
          <HelpCircle size={14} />
        </IconButton>
      </Box>
      {control}
    </Box>
  );
}

const MESH_LIGHTING_OPTIONS: Array<{ value: MeshLighting; label: string }> = [
  { value: "default", label: "Default" },
  { value: "full", label: "Full" },
  { value: "soft", label: "Soft" },
  { value: "flat", label: "Flat" },
];

const MESH_OUTLINE_OPTIONS = [
  { value: 0, label: "Off" },
  { value: 1, label: "Thin" },
  { value: 2, label: "Medium" },
  { value: 3.5, label: "Thick" },
];

const MESH_BACKGROUND_OPTIONS: Array<{ value: MeshBackground; label: string }> = [
  { value: "light", label: "Light" },
  { value: "white", label: "White" },
  { value: "black", label: "Black" },
  { value: "gradient", label: "Gradient" },
];

// How the scene around the surface looks: lighting, silhouettes, background, depth cue, caps and projection.
function MeshLookControls({
  style,
  onChange,
  onHelp,
}: {
  style: MeshRenderStyle;
  onChange: (patch: Partial<MeshRenderStyle>) => void;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
}) {
  const selectProps = { MenuProps: { disablePortal: true } };
  return (
    <>
      <ParamRow
        label="Lighting"
        helpKey="lighting3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={style.lighting}
            onChange={(event) => onChange({ lighting: event.target.value as MeshLighting })}
            SelectProps={{ ...selectProps, SelectDisplayProps: { "aria-label": "Surface lighting" } as React.HTMLAttributes<HTMLDivElement> }}
          >
            {MESH_LIGHTING_OPTIONS.map((option) => (
              <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
            ))}
          </TextField>
        }
      />
      <ParamRow
        label="Silhouettes"
        helpKey="outline3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={style.outlineWidth}
            onChange={(event) => onChange({ outlineWidth: Number(event.target.value) })}
            SelectProps={{ ...selectProps, SelectDisplayProps: { "aria-label": "Surface silhouettes" } as React.HTMLAttributes<HTMLDivElement> }}
          >
            {MESH_OUTLINE_OPTIONS.map((option) => (
              <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
            ))}
          </TextField>
        }
      />
      <ParamRow
        label="Background"
        helpKey="background3d"
        onHelp={onHelp}
        control={
          <TextField
            size="small"
            select
            value={style.background}
            onChange={(event) => onChange({ background: event.target.value as MeshBackground })}
            SelectProps={{ ...selectProps, SelectDisplayProps: { "aria-label": "Surface background" } as React.HTMLAttributes<HTMLDivElement> }}
          >
            {MESH_BACKGROUND_OPTIONS.map((option) => (
              <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>
            ))}
          </TextField>
        }
      />
      <ParamRow
        label="Depth cue"
        helpKey="depthCue3d"
        onHelp={onHelp}
        control={
          <Switch
            size="small"
            checked={style.depthCue}
            onChange={(event) => onChange({ depthCue: event.target.checked })}
            slotProps={{ input: { "aria-label": "Depth cue" } }}
          />
        }
      />
      <ParamRow
        label="Caps"
        helpKey="caps3d"
        onHelp={onHelp}
        control={
          <Switch
            size="small"
            checked={style.caps}
            onChange={(event) => onChange({ caps: event.target.checked })}
            slotProps={{ input: { "aria-label": "Clipping caps" } }}
          />
        }
      />
      <ParamRow
        label="Projection"
        helpKey="projection3d"
        onHelp={onHelp}
        control={
          <ToggleButtonGroup
            size="small"
            exclusive
            value={style.projection}
            onChange={(_, value) => value && onChange({ projection: value as MeshProjection })}
          >
            <ToggleButton value="perspective">persp.</ToggleButton>
            <ToggleButton value="orthographic">ortho.</ToggleButton>
          </ToggleButtonGroup>
        }
      />
    </>
  );
}

// The color of a solid surface, and going back to the one of the colormap
function SurfaceColorRow({
  color,
  onChange,
  onHelp,
}: {
  color: string | null;
  onChange: (color: string | null) => void;
  onHelp: (key: string) => (e: React.MouseEvent<HTMLElement>) => void;
}) {
  return (
    <ParamRow
      label="Surface color"
      helpKey="surfaceColor3d"
      onHelp={onHelp}
      control={
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <input
            type="color"
            aria-label="Surface color"
            value={color ?? "#52b894"}
            onChange={(event) => onChange(event.target.value)}
            style={{ width: 36, height: 26, padding: 0, border: "none", background: "none", cursor: "pointer" }}
          />
          <Button size="small" disabled={!color} onClick={() => onChange(null)} sx={{ textTransform: "none", minWidth: 0 }}>
            Reset
          </Button>
        </Box>
      }
    />
  );
}

// How the color overlay of the slices is named when its section is closed
const COLOR_OVERLAY_NAMES: Record<string, string> = { solid: "solid", density: "density", components: "regions" };

// A group of options that is seldom changed: closed until its title is clicked
function CollapsibleSection({
  title,
  summary = "",
  defaultOpen = false,
  children,
}: {
  title: string;
  /** Said next to the closed title, so what is active is not hidden */
  summary?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        <Button
          size="small"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          startIcon={open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          sx={{ justifyContent: "flex-start", textTransform: "none", color: "text.primary", fontWeight: 600, px: 0.5 }}
        >
          {title}
        </Button>
        {!open && summary && (
          <Typography color="primary" sx={{ fontSize: 13.5 }}>{summary}</Typography>
        )}
      </Box>
      {open && <Box sx={{ display: "flex", flexDirection: "column", gap: 1.25 }}>{children}</Box>}
    </>
  );
}

function useElementSize<T extends Element>(ref: React.RefObject<T | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ width: r.width, height: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

function getDimsZYXtoXYZ(info: any): Record<"x" | "y" | "z", number> {
  const raw = info?.dims || info?.shape || info?.size || [];
  if (Array.isArray(raw) && raw.length >= 3) {
    const z = Number(raw[0]) || 0;
    const y = Number(raw[1]) || 0;
    const x = Number(raw[2]) || 0;
    return { x, y, z };
  }
  return {
    x: Number(info?.width ?? 0),
    y: Number(info?.height ?? 0),
    z: Number(info?.depth ?? info?.slices ?? 0),
  };
}

function getVoxelScale(info: any): VoxelScale {
  const raw = info?.voxelSize;

  if (Array.isArray(raw) && raw.length >= 3) {
    const x = Number(raw[0]);
    const y = Number(raw[1]);
    const z = Number(raw[2]);

    if ([x, y, z].every((value) => Number.isFinite(value) && value > 0)) {
      return { x, y, z, unit: "Å" };
    }
  }

  const samplingRate = Number(info?.samplingRate ?? info?.sampling_rate ?? info?.pixelSize);
  if (Number.isFinite(samplingRate) && samplingRate > 0) {
    return { x: samplingRate, y: samplingRate, z: samplingRate, unit: "Å" };
  }

  return { x: 1, y: 1, z: 1, unit: "px" };
}

function dimsToStringXYZ(d: Record<"x" | "y" | "z", number>) {
  return d.x && d.y && d.z ? `${d.x} × ${d.y} × ${d.z}` : "–";
}

function num(n: any) {
  return Number.isFinite(n) ? Number(n).toFixed(3) : "–";
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <Box sx={{ display: "flex", gap: 1 }}>
      <Typography variant="caption" color="text.secondary">
        {label}:
      </Typography>
      <Typography variant="caption">{value}</Typography>
    </Box>
  );
}

function normalize3dPayload(raw: any): {
  dims: { x: number; y: number; z: number };
  values: number[] | Float32Array;
  order: "zyx" | "xyz";
  min?: number;
  max?: number;
} {
  const dimsRaw = raw?.dims;
  const shapeRaw = raw?.shape ?? raw?.size;

  let x = 0, y = 0, z = 0;

  if (Array.isArray(dimsRaw) && dimsRaw.length >= 3) {
    x = Number(dimsRaw[0]) || 0;
    y = Number(dimsRaw[1]) || 0;
    z = Number(dimsRaw[2]) || 0;
  } else if (Array.isArray(shapeRaw) && shapeRaw.length >= 3) {
    z = Number(shapeRaw[0]) || 0;
    y = Number(shapeRaw[1]) || 0;
    x = Number(shapeRaw[2]) || 0;
  }

  let values: number[] | Float32Array = [];
  const vRaw = raw?.values ?? raw?.data ?? raw?.volume;

  if (vRaw instanceof Float32Array) {
    values = vRaw;
  } else if (Array.isArray(vRaw)) {
    if (Array.isArray(vRaw[0])) {
      values = flatten3dNested(vRaw as any);
      if (!x || !y || !z) {
        z = vRaw.length;
        y = (vRaw[0] as any).length;
        x = ((vRaw[0] as any)[0] as any).length;
      }
    } else {
      values = (vRaw as any[]).map((n) => Number(n) || 0);
    }
  }

  const orderRaw = (raw?.order ?? raw?.dimsOrder ?? "zyx").toLowerCase();
  const order: "zyx" | "xyz" = orderRaw === "xyz" ? "xyz" : "zyx";

  return { dims: { x, y, z }, values, order, min: raw?.min, max: raw?.max };
}

function flatten3dNested(v: number[][][]): number[] {
  const out: number[] = [];
  for (let k = 0; k < v.length; k++) {
    const yz = v[k] || [];
    for (let j = 0; j < yz.length; j++) {
      const row = yz[j] || [];
      for (let i = 0; i < row.length; i++) out.push(Number(row[i]) || 0);
    }
  }
  return out;
}

function clampInt(v: any, lo: number, hi: number) {
  const n = Number.parseInt(String(v), 10);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function clampFloat(v: any, lo: number, hi: number) {
  const n = Number.parseFloat(String(v));
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

function formatSci(v: number) {
  if (!Number.isFinite(v)) return "–";
  const av = Math.abs(v);
  if (av >= 1000 || (av > 0 && av < 0.001)) return v.toExponential(2);
  return v.toFixed(3);
}

function firstFiniteNumber(...values: any[]) {
  for (const value of values) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function toPlotlyColorscale(name: string) {
  const n = (name || "viridis").toLowerCase();
  if (n === "gray" || n === "grey") return "Greys";
  if (n === "turbo") return "Turbo";
  if (n === "cividis") return "Cividis";
  if (n === "inferno") return "Inferno";
  if (n === "plasma") return "Plasma";
  if (n === "magma") return "Magma";
  return "Viridis";
}

function clampIsoLevelToOpenRange(
  value: number | null,
  range: [number, number] | null,
) {
  if (value == null || !range) return value;

  const [min, max] = range;
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return value;
  }

  const eps = Math.max((max - min) * 1e-5, Number.EPSILON * 100);
  return Math.max(min + eps, Math.min(max - eps, value));
}

function clampValueToRange(value: number, range: [number, number]) {
  const [min, max] = range;

  if (!Number.isFinite(value)) return min;
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return value;
  }

  return Math.max(min, Math.min(max, value));
}

function getHistogramDisplayRange(
  histogram: HistogramData | null,
  lowQuantile: number,
  highQuantile: number,
): [number, number] | null {
  if (!histogram?.binEdges?.length || !histogram?.counts?.length) {
    return null;
  }

  const low = histogramWeightedQuantile(histogram, lowQuantile);
  const high = histogramWeightedQuantile(histogram, highQuantile);

  if (low == null || high == null || high <= low) {
    return null;
  }

  const padding = Math.max((high - low) * 0.04, Number.EPSILON * 100);
  return [low - padding, high + padding];
}

function histogramWeightedQuantile(
  histogram: HistogramData,
  quantile: number,
): number | null {
  const edges = histogram.binEdges;
  const counts = histogram.counts;

  if (edges.length < 2 || counts.length === 0) {
    return null;
  }

  const total = counts.reduce((sum, count) => {
    const value = Number(count);
    return Number.isFinite(value) && value > 0 ? sum + value : sum;
  }, 0);

  if (!Number.isFinite(total) || total <= 0) {
    return null;
  }

  const target = Math.max(0, Math.min(1, quantile)) * total;
  let cumulative = 0;

  for (let i = 0; i < counts.length; i += 1) {
    const count = Number(counts[i]);
    if (!Number.isFinite(count) || count <= 0) continue;

    const left = Number(edges[i]);
    const right = Number(edges[i + 1]);

    if (!Number.isFinite(left) || !Number.isFinite(right)) continue;

    const previous = cumulative;
    cumulative += count;

    if (cumulative >= target) {
      const fraction = count > 0 ? (target - previous) / count : 0;
      return left + Math.max(0, Math.min(1, fraction)) * (right - left);
    }
  }

  const last = Number(edges[edges.length - 1]);
  return Number.isFinite(last) ? last : null;
}
