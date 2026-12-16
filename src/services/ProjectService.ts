import type { RemoteDisplay } from "@/api/remoteDisplays";
/** Advisory protocol-level viewer metadata; never an execution permission. */
export type ProtocolViewerCandidate = {
  id: string;
  name: string;
  /** The viewer's own name (its desktop label), when it has one. */
  label?: string;
  /** "protocol-form" for desktop "Analyze results" viewers; others show single objects. */
  viewerKind?: string;
  webReady?: boolean;
  webLaunchAllowed?: boolean;
  formSchema?: {
    status?: string;
    sections?: Array<{
      label?: string;
      fields?: Array<Record<string, unknown>>;
      groups?: Array<{ label?: string; fields?: Array<Record<string, unknown>> }>;
    }>;
    fieldsDiscovered?: number;
    hiddenFields?: number;
    dynamicDefinitionsSkipped?: number;
  } | null;
  actionSchema?: {
    status?: string;
    actions?: Array<Record<string, unknown>>;
  } | null;
  contractValidation?: {
    status?: string;
    webReady?: boolean;
    issues?: string[];
    blockers?: string[];
  };
};
export type ProtocolViewerCandidatesResponse = {
  projectId?: number;
  protocolId?: string;
  protocolClassName?: string;
  protocolStatus?: string;
  viewers: ProtocolViewerCandidate[];
  runtimePreviewAvailable?: boolean;
};

/** An object a summary line links to ([[sci-open:ID][name]]): the protocol output it is. */
export type ProtocolSummaryObject = { protocolId: number; outputName: string; className: string; label: string };

/** A protocol's summary as the desktop Summary tab shows it; the lines keep Scipion's markup. */
export type ProtocolSummary = {
  lines: string[];
  objects: Record<string, ProtocolSummaryObject>;
  hasWarnings: boolean;
};

/** A place in a protocol's log: a line of text, the log it is in (stdout, stderr) and its line number. */
export type ProtocolLogPlace = { text: string; line: number | null; channel: string | null };

/** Why a protocol failed, read from its logs: the cause when it is a known error, the error and the command. */
export type ProtocolFailure = {
  failed: boolean;
  cause?: { id: string; category: string; title: string; hint: string } | null;
  error?: ProtocolLogPlace | null;
  command?: ProtocolLogPlace | null;
  traceback?: Array<{ text: string; line: number }>;
  hasLogs?: boolean;
};

/** Inert schema returned only by the explicit experimental admin POST. */
export type ProtocolViewerRuntimePreview = {
  status: "runtime-preview";
  source: "isolated-worker";
  projectId: number;
  protocolId: string;
  viewerId: string;
  sections: Array<Record<string, unknown>>;
  fieldsDiscovered: number;
  omittedFields: number;
  webReady: false;
  renderable: false;
  executionAllowed: false;
  conditionalFields?: Array<Record<string, unknown>>;
  instanceEligibility?: string;
  /** Fields with a visualize handler (the desktop "eye" buttons). */
  actions?: string[];
};

/** Scalar form values sent with a viewer action, keyed by field name. */
export type ProtocolViewerActionValues = Record<string, string | number | boolean | null>;

/** What one viewer action produced; validated by protocol_viewer_action_result. */
/** An output of the protocol (or one item of it): what a viewer of objects shows instead of the protocol. */
export type ProtocolViewerTarget = { outputName: string; itemId?: string | null };

export type ProtocolViewerActionResponse = {
  status: "viewer-action";
  projectId: number;
  protocolId: string;
  viewerId: string;
  action: string;
  items: Array<Record<string, unknown>>;
  messages: Array<Record<string, unknown>>;
  omittedItems: number;
  /** The programs the action opened, shown in a window of the web (the browser is on another computer). */
  display?: RemoteDisplay;
};

// src/services/ProjectService.ts

import { loadWorkflowPayload } from "@/api/projects";
import type { AngularDistribution, AtomicModelAlone, AtomicModelForMap, AtomicModelMapFit, AtomicModelMove, AtomicModelPartRef, OutputAtomicModel, ProjectAtomicModel, ProjectionAlignedSet, ProjectVolumeOutput, UploadedFile, UploadOptions, VolumeSurfaceColorSource } from "@/api/projects";


export type AuthenticatedRequestOptions = {
  signal?: AbortSignal;
  cache?: RequestCache;
};

export type SystemVersionInfo = {
  apiVersion?: string | null;
  webVersion?: string | null;
  currentVersion?: string | null;
  lastUpdateVersion?: string | null;
  lastUpdateAt?: string | null;
  updateBaseUrl?: string | null;
  serveWeb?: boolean;
  webDistPath?: string | null;
};

export type SystemUpdateCheck = SystemVersionInfo & {
  checkOk: boolean;
  error?: string | null;
  manifestUrl?: string | null;
  latestVersion?: string | null;
  updateAvailable: boolean;
  apiArchive?: string | null;
  webArchive?: string | null;
  apiArchiveUrl?: string | null;
  webArchiveUrl?: string | null;
  updateCommand?: string | null;
};

export type ProjectThumbnailOutputItem = {
  outputName?: string | null;
  outputClassName?: string | null;
  exists?: boolean;
  thumbnailUrl?: string | null;
  thumbnailDataUrl?: string | null;
  thumbnailRebuildUrl?: string | null;
};

// The thumbnails of a project from GET /projects/{id}/thumbnails: every URL
// names the signature of its output, so its image never changes.
export type ProjectThumbnailState = "ready" | "pending" | "unavailable";

export type ProjectThumbnailEntry = {
  outputName: string;
  outputClassName?: string | null;
  signature: string;
  state: ProjectThumbnailState;
  url: string;
};

export type ProjectThumbnailListGroup = {
  protocolId: string;
  label?: string;
  status?: string;
  outputs: ProjectThumbnailEntry[];
};

export type ProjectThumbnailList = {
  projectId: number;
  size: number;
  scope: "card" | "graph";
  groups: ProjectThumbnailListGroup[];
};

export type ProjectThumbnailListOptions = {
  scope?: "card" | "graph";
  size?: number;
  maxProtocols?: number;
  maxOutputsPerProtocol?: number;
  signal?: AbortSignal;
};

export type ProjectThumbnailGroup = {
  protocolId: Id;
  label?: string;
  status?: string;
  outputs: ProjectThumbnailOutputItem[];
};

export type ProjectThumbnailSourceOptions = {
  sourceUrl?: string | null;
};

export type ProjectThumbnailItemsOptions =
  ProjectThumbnailSourceOptions &
  AuthenticatedRequestOptions & {
    size?: number;
    maxProtocols?: number;
    maxOutputsPerProtocol?: number;
    inlineImages?: boolean;
  };

export type ProjectThumbnailObjectUrlOptions =
  ProjectThumbnailSourceOptions &
  AuthenticatedRequestOptions & {
    size?: number;
  };

export type ProtocolOutputThumbnailRequestItem = {
  protocolId: Id;
  outputName: string;
};

export type ProtocolOutputThumbnailItem = {
  protocolId: Id;
  outputName: string;
  outputClassName?: string | null;
  exists?: boolean;
  cached?: boolean;
  thumbnailUrl?: string | null;
  thumbnailDataUrl?: string | null;
  error?: string | null;
};

export type ProtocolOutputThumbnailsResponse = {
  projectId: Id;
  size: number;
  items: ProtocolOutputThumbnailItem[];
};

export type ProtocolOutputThumbnailsOptions =
  AuthenticatedRequestOptions & {
    size?: number;
    inlineImages?: boolean;
    outputs: ProtocolOutputThumbnailRequestItem[];
  };


/** Protocol steps. */
export type ProtocolStep = {
  index: number;
  name: string;
  status: string;
  prerequisites?: number[];
  args?: unknown;
  initTime?: string | null;
  endTime?: string | null;
  elapsedSeconds?: number | null;
  error?: string | null;
  interactive?: boolean;
  needsGpu?: boolean;
  event?: string | null;
  updatedAt?: string | null;
};

export type ProtocolStepStatus = "new" | "finished";

/** A launched protocol waiting for one of its user's run slots (Settings → Instance). */
export type RunSlotWait = { inUse: number; limit: number };

export type ProtocolRuntimeSummary = {
  protocolId: string;
  status: string;
  waitingForSlot?: RunSlotWait | null;

  cpuTimeSeconds: number;
  elapsedTimeSeconds: number;

  elapsedSessionId?:
  | string
  | null;

  stepsDone: number;
  numberOfSteps: number;
  gpuIndicatorEligible?: boolean;
  outputs?: unknown[];
};

/** Common ID type to accept either string or number seamlessly. */
export type Id = string | number | null | undefined;

/** Payload for creating a project. */
export type ProjectPayload = { name: string; description?: string };

/** Payload for importing a project. */
export type ImportProjectPayload = {
  projectLocation: string;
  projectName?: string;
  /** Made for this import: how far it has gone is read with fetchProjectImportProgress. */
  importId?: string;
};

/** How far a project import has gone: its step and how much of it is done (bytes, or protocols). */
export type ProjectImportProgress = {
  step: "starting" | "checking" | "counting" | "copying" | "reading" | "finishing" | "done" | "failed";
  done: number;
  total: number;
  unit?: "bytes" | "protocols" | "";
  files?: number;
  error?: string | null;
  startedAt?: number;
  stepStartedAt?: number;
  updatedAt?: number;
};

/** Volume list item used by Analyze Results. */
export type VolumeListItem = {
  /** Unique id for the volume (index, db id, or filename). */
  id: string | number;
  /** Persistent Scipion item identity used by item-attached PostgreSQL state. */
  scipionItemId?: string | number | null;
  /** Human-friendly label to display in the left panel list. */
  name: string;
};

/** One persisted Scipion Set member: this is NOT a resolved Pointer. */
export type PointerSelectableSetItem = {
  /** Scipion object ID inside the Set (never an array position). */
  scipionItemId: number;
  name: string;
  enabled: boolean;
  itemClassName: string;
  /** Opt-in only: an executable native reference authored by ScipionAPI. */
  value?: string;
  /** Opt-in selection metadata; never synthesize from scipionItemId. */
  selectionKind?: "set-item";
  selectable?: boolean;
  pointerClass?: string;
  parentId?: string;
  protocolId?: string;
  key?: string;
};

/** Backend keyset pagination response for any persisted Set output. */
export type PointerSelectableSetItemsPage = {
  items: PointerSelectableSetItem[];
  nextCursor: string | null;
};

export type PointerSelectableSetItemsOptions = {
  /** Persisted scipionItemId cursor. Omit/null for the first page. */
  cursor?: string | null;
  /** Page size; ScipionAPI enforces 1..100 and defaults to 50. */
  limit?: number;
  /** Request server-authored native values. Omitted/false means metadata only. */
  includePointerValues?: boolean;
};

/** Minimal volume metadata for the slice viewer. */
export type VolumeInfo = {
  /** Total number of slices along the chosen axis (UI uses 1-based index). */
  slices: number;
  /** Optional raw shape [Z, Y, X] or [depth, height, width]. */
  shape?: [number, number, number];
  /** Optional voxel size tuple. Units depend on backend (e.g., Å/px or nm/px). */
  voxelSize?: [number, number, number];
  /** Optional dtype string (e.g., "float32", "uint16"). */
  dtype?: string;
};

/** Extra options when building the slice image URL. */
export type VolumeSliceOptions = {
  axis?: "x" | "y" | "z";
  cmap?: string;
  normalize?: "minmax" | "zscore" | "none";
  windowMin?: number;
  windowMax?: number;
  scale?: number;
  inline?: boolean;
  signal?: AbortSignal;
  format?: "png" | "webp" | "jpeg";
  thumb?: number;
  fast?: boolean;
  quality?: number;
};

export type VolumeSliceObjectUrl = {
  url: string;
  revoke: () => void;
};

export type VolumeSliceBatchItem = {
  axis: "x" | "y" | "z";
  index: number;
};

export type VolumeSliceBatchResultItem = {
  axis: "x" | "y" | "z";
  index: number;
  contentType?: string | null;
  dataUrl: string;
  width?: number;
  height?: number;
};

export type VolumeSliceBatchResult = {
  volumeId: string;
  fmt: string;
  items: VolumeSliceBatchResultItem[];
  errors?: Array<{
    axis: string;
    index: number;
    error: string;
  }>;
};

/** Shared render options for a batch of volume slices, plus which (axis, index) pairs to render. */
export type VolumeSliceBatchOptions = {
  items: VolumeSliceBatchItem[];
  cmap?: string;
  normalize?: "minmax" | "zscore" | "none";
  windowMin?: number;
  windowMax?: number;
  scale?: number;
  format?: "png" | "webp" | "jpeg";
  thumb?: number;
  fast?: boolean;
  quality?: number;
  signal?: AbortSignal;
};

/** Histogram data for a volume, already aggregated in bins. */
export type VolumeHistogram = {
  // Normalized fields for the viewer
  bins?: number[];
  counts?: number[];

  // Raw backend variants (keep them optional)
  binEdges?: number[];
  bin_edges?: number[];
  values?: number[];

  range?: [number, number];
  totalVoxels?: number;
};

/** Optional parameters to control histogram generation in the backend. */
export type VolumeHistogramOptions = {
  /** Desired number of bins. Backend may clamp this value. */
  bins?: number;
  /** Optional minimum of the value range. */
  rangeMin?: number;
  /** Optional maximum of the value range. */
  rangeMax?: number;
};

export type VolumeData3dOptions = {
  /** Maximum size for the longest dimension after downsampling. */
  maxDim?: number; // default backend: 160
  /** Downsampling method. */
  method?: "binning" | "stride" | "none"; // default backend: "binning"
  /** Optional abort signal to cancel the request. */
  signal?: AbortSignal;
};

/**
 * Normalized 3D volume payload for Plotly.
 * Backend is expected to return a downsampled cube and metadata.
 * `data` is a flat array; `order` tells how to reshape.
 */
export type VolumeData3d = {
  id?: string | number;
  name?: string;

  /** Dimensions in (x, y, z). */
  dims: [number, number, number];

  /** Flattened voxel values, X varying fastest for order="zyx". */
  values: number[] | Float32Array;

  /** Legacy compatibility payload. */
  data?: number[];

  order?: "zyx" | "xyz";
  voxelSize?: [number, number, number];

  min?: number;
  max?: number;
  mean?: number;
  std?: number;
};


// ─────────────────────────────────────────────────────────────────────────────
// Coordinates3D + linked tomograms (SetOfCoordinates3D support)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Single 3D coordinate in tomogram space.
 * Extra fields (label, score, etc.) can be attached by the backend.
 */
export type Coordinates3dPoint = {
  x: number;
  y: number;
  z: number;
  id?: number | string;
  label?: number | string;
  score?: number;
  [key: string]: unknown;
  matrix?: any | [];
};

/**
 * One tomogram entry associated with a SetOfCoordinates3D.
 * It can optionally reference the tomogram volume output so the UI can
 * jump into a slice/3D viewer for the same volume.
 */
export type Coordinates3dTomogram = {
  /** Tomogram identifier (index, db id, etc.). */
  id: Id;
  /** Human-friendly label for the tomogram. */
  label?: string;

  /** Optional output name where the tomogram volume lives. */
  tomogramOutputName?: string;
  /** Optional volume id within the tomogram output. */
  tomogramVolumeId?: Id;

  /** Optional tomogram dimensions [X, Y, Z]. */
  dims?: [number, number, number];
  /** Optional voxel size [sx, sy, sz]. Units depend on backend. */
  voxelSize?: [number, number, number];

  /** Optional count of coordinates for quick overview. */
  count?: number;
};

/**
 * Coordinates payload for a single tomogram.
 */
export type Coordinates3dTomogramPoints = {
  tomoId: Id;
  /** Optional tomogram dimensions [X, Y, Z]. */
  dims?: [number, number, number];
  /** Optional voxel size [sx, sy, sz]. */
  voxelSize?: [number, number, number];
  /** List of coordinates in tomogram space. */
  coords: Coordinates3dPoint[];
};

export type Coordinates3dGalleryPoint = {
  id: string;
  x: number;
  y: number;
  z: number;
};

export type Coordinates3dGalleryView = "xy" | "xz" | "yz" | "triple";

export type Coordinates3dGalleryRequest = {
  points: Coordinates3dGalleryPoint[];
  boxSize: number;
  size?: number;
  format?: "png" | "webp" | "jpeg";
  quality?: number;
  view?: Coordinates3dGalleryView;
};

export type Coordinates3dGalleryItem = {
  id: string;
  dataUrl: string;
};

export type Coordinates3dGalleryResult = {
  items: Coordinates3dGalleryItem[];
  errors?: Array<{
    id: string;
    detail: string;
  }>;
  boxSize: number;
  size: number;
  format: string;
  view: Coordinates3dGalleryView;
};

/**
 * Payload to create a new SetOfCoordinates3D output from an edited list of points.
 * The backend should interpret `coords` as a full replacement for the selected tomogram.
 */
export type CreateCoords3dOutputFromPointsPayload = {
  /** Name for the newly created output. */
  newOutputName: string;

  /** Tomogram identifier within the source SetOfCoordinates3D. */
  tomoId: Id;

  /**
   * Full coordinates list for this tomogram.
   * Each item is expected to keep x/y/z and may include score/radius/classId/id/tomoId.
   */
  coords: Array<
    Coordinates3dPoint & {
      /** Optional class id used by the UI. */
      classId?: string | number | null;
      /** Optional radius used by the UI. */
      radius?: number;
      /** Optional tomo id per point (kept for round-tripping). */
      tomoId?: Id;
    }
  >;

  /** Optional tomogram dimensions [X, Y, Z] for backend validation. */
  dims?: [number, number, number];

  /** Optional voxel size [sx, sy, sz] for backend bookkeeping. */
  voxelSize?: [number, number, number];
};

export type CreateCoords3dOutputFromPointsResult = {
  success: boolean;
  outputName: string;
  message?: string;
  data?: unknown;
};

export type CreateCoords3dOutputFromPointsOptions = {
  signal?: AbortSignal;
};

// ─────────────────────────────────────────────────────────────────────────────
// Metadata table basic types (en paralelo a los de api/projects.ts)
// ─────────────────────────────────────────────────────────────────────────────

export type MetadataRendererType = "int" | "float" | "bool" | "matrix" | "image" | "str";

export interface MetadataColumn {
  name: string;
  alias: string;
  index: number;
  sortable: boolean;
  visible: boolean;
  rendererType: MetadataRendererType;
  decimals: number | null;
  hasTransformation: boolean;
}

export interface MetadataTableInfo {
  name: string;
  alias: string;
  rowCount: number;
  hasColumnId: boolean;
}

export interface MetadataTableSchema {
  name: string;
  alias: string;
  hasColumnId: boolean;
  columns: MetadataColumn[];

  /** Optional actions advertised by the backend for this table. */
  actions?: string[];

  /** Optional column names advertised by the backend as gallery metadata. */
  additionalInfoColumns?: string[];
}

export type MetadataTableActionPayload = {
  /** Action label as provided by schema.actions */
  action: string;

  /** Subset name or action-specific label */
  subsetName?: string;

  /** Selected row ids */
  ids: Array<number | string>;
};

export type MetadataTableActionResult = {
  success: boolean;
  message?: string;

  /** Optional backend payload for caller-specific follow-ups */
  data?: unknown;
};

export type MetadataCell =
  | number
  | string
  | boolean
  | { kind: "image"; path: string }
  | { kind: "matrix"; value: any };

export interface MetadataRow {
  id: number;
  values: MetadataCell[];
}

export interface MetadataPage {
  pageNumber: number;
  pageSize: number;
  totalRows: number;
  rows: MetadataRow[];
}
// ─────────────────────────────────────────────────────────────────────────────
// Analyze Results (FSCs)
// ─────────────────────────────────────────────────────────────────────────────
export type FscPoint = {
  x: number;
  y: number;
  label?: string;
  xKind?: "frequency" | "resolution";
};


// ─────────────────────────────────────────────────────────────────────────────
// Analyze Results (Tilt series)
// ─────────────────────────────────────────────────────────────────────────────

/** Basic item for a tilt series in a SetOfTiltSeries output. */
export type TiltSeriesListItem = {
  /** Tilt series identifier (index, db id, etc.). */
  id: Id;
  /** Human-friendly label to display in the list. */
  label: string;
  /** Optional number of tilt images in this series. */
  nTilts?: number;
  /** Optional image dimensions [width, height] in pixels. */
  dims?: [number, number];
  /** Optional pixel size (for example Å/px). */
  pixelSize?: number;
};

/** Extra options when requesting a single tilt image. */
export type TiltImageOptions = {
  /** Target size in pixels for the longest side. */
  size?: number;
  /** Output format for the rendered image. */
  format?: "png" | "webp" | "jpeg";
  /** Whether to apply alignment or contrast corrections in backend. */
  applyTransform?: boolean;
  /** AbortSignal to cancel in-flight HTTP requests. */
  signal?: AbortSignal;
};

export type TiltSeriesBatchPreviewItem = {
  index: number;
  contentType?: string | null;
  dataUrl: string;
  cache?: string | null;
};

export type TiltSeriesBatchPreviewResult = {
  tiltSeriesId: string;
  size: number;
  fmt: string;
  applyTransform: boolean;
  items: TiltSeriesBatchPreviewItem[];
  errors?: Array<{
    index: number;
    error: string;
  }>;
};

export type TiltSeriesBatchPreviewOptions = {
  indices: number[];
  size?: number;
  format?: "png" | "webp" | "jpeg";
  applyTransform?: boolean;
  signal?: AbortSignal;
};

export type TiltExclusionsPayload = Record<
  string,
  {
    excluded: boolean;
    tiltimages: number[];
  }
>;

export type CTFTomoExclusionsPayload = TiltExclusionsPayload;

export type CtfModelListItem = {
  ctfId: Id;
  position: number;
  micrographId: Id;
  micrographName: string;
  excluded: boolean;
  failed: boolean;
  defocusU?: number | null;
  defocusV?: number | null;
  astigmatism?: number | null;
  defocusAngle?: number | null;
  defocusRatio?: number | null;
  phaseShift?: number | null;
  resolution?: number | null;
  fitQuality?: number | null;
  psdFile?: string | null;
};

export type CtfModelListResult = {
  ctfs: CtfModelListItem[];
  total: number;
};

export type CtfImagePreviewOptions = AuthenticatedRequestOptions & {
  size?: number;
  format?: "png" | "webp" | "jpeg";
  quality?: number;
};

// Shared object-url result type used by image viewers
export type ObjectUrlResult = {
  url: string;
  revoke: () => void;
  originalWidth?: number | null;
  originalHeight?: number | null;
};

// Generic options for fetching 2D image slices / previews from the API
export type FetchImageSliceOptions = {
  // Common sampling / slicing options
  index?: number; // slice index along the chosen axis
  axis?: "x" | "y" | "z";

  // Color / normalization
  cmap?: string;
  colormap?: string;
  format?: "png" | "webp" | "jpeg";
  fmt?: string;
  normalize?: string; // e.g. "minmax", "zscore", etc.

  // Geometry / scaling
  scale?: number;
  thumb?: number;
  fast?: boolean;
  quality?: number;

  // Tilt / metadata specific
  size?: number;
  applyTransform?: boolean;

  // Abort support for fetch
  signal?: AbortSignal;
};

export type VolumeSurfaceMethod =
  | "binning"
  | "stride"
  | "linear"
  | "fourier"
  | "none";

// One tilt image reduced for the viewer (8 bits over mean +/- 5 standard
// deviations of the original values; ``low``/``high`` give the values of 0 and 255).
export type TiltStackFrame = {
  index: number;
  tiltAngle?: number | null;
  rot?: number | null;
  shiftX?: number | null;
  shiftY?: number | null;
  width?: number;
  height?: number;
  origWidth?: number;
  origHeight?: number;
  binning?: number;
  mean?: number;
  std?: number;
  low?: number;
  high?: number;
  // Row by row, the first row of the file first; absent with an error.
  data?: Uint8Array;
  error?: string;
};

export type TiltSeriesStack = {
  tiltSeriesId: string;
  maxDim: number;
  // The previews show the images flipped vertically.
  flipVertically: boolean;
  frames: TiltStackFrame[];
};

export type TiltSeriesStackOptions = {
  indices?: number[];
  maxDim?: number;
  signal?: AbortSignal;
};

// A tomogram reduced for a viewer that cuts its slices itself: 8 bits per
// voxel (z, y, x; ``low``/``high`` are the values of 0 and 255), one contrast
// window for every slice.
export type TomogramVolumeStack = {
  width: number;
  height: number;
  depth: number;
  origWidth: number;
  origHeight: number;
  origDepth: number;
  // Original voxels per reduced voxel along x, y, z.
  binning: [number, number, number];
  mean: number;
  std: number;
  low: number;
  high: number;
  data: Uint8Array;
};

export interface VolumeSurfaceMesh {
  kind: "surfaceMesh";
  level: number;
  rangeMin?: number;
  rangeMax?: number;
  dims: [number, number, number];
  sourceDims?: [number, number, number];
  order: "zyx" | "xyz";
  vertexCount: number;
  triangleCount: number;
  marchingCubesStep?: number;
  minComponentTriangles?: number;
  smoothingIterations?: number;
  removedComponents?: number;
  // Plain arrays from JSON, typed arrays from the binary transport.
  vertices: ArrayLike<number>;
  normals: ArrayLike<number>;
  indices: ArrayLike<number>;
  values?: ArrayLike<number>;
  // With colorBy: the other map's value at each vertex and the range of its valid (positive) values
  colorValues?: ArrayLike<number>;
  colorRange?: [number, number] | null;
  colorSource?: VolumeSurfaceColorSource;
  center?: number[];
  scale?: number;
  maxDim?: number;
  method?: VolumeSurfaceMethod;
  volumeId?: string;
  outputName?: string;
}

export interface VolumeSurfaceMeshOptions {
  level?: number | null;
  maxDim?: number;
  method?: VolumeSurfaceMethod;
  maxTriangles?: number;
  minComponentTriangles?: number;
  smoothingIterations?: number;
  colorBy?: VolumeSurfaceColorSource;
  signal?: AbortSignal;
}


export type AnalyzeViewerResolveContext = {
  projectId: Id;
  protocolId: Id;
  protocolLabel?: string;

  outputName: string;

  // Minimal identity for routing decisions
  pointerClass?: string;
  paramClass?: string;

  // Optional extra hints (do not require sending the whole outputRaw)
  value?: string;
  info?: string;
  parentId?: Id;
};

export type AnalyzeViewerResolveDecision =
  | {
    handled: false;
  }
  | {
    handled: true;
    // Usually a Flask route that will render the viewer
    url: string;

    // Optional behavior hints for the frontend
    target?: "_self" | "_blank";
    kind?: "redirect" | "iframe";
    title?: string;
  };


export type IntegratedContextStatus =
  | "available"
  | "related"
  | "derived"
  | "missing"
  | "unknown"
  | "inferred";

export type IntegratedContextLink = {
  protocolId?: Id;
  publicProtocolId?: Id;
  outputName?: string | null;
  itemId?: Id;
  label?: string | null;
  status?: IntegratedContextStatus | null;
};

export type IntegratedContextItemRelation = {
  key: string;
  label?: string | null;

  tiltSeriesId?: Id;
  ctfSeriesId?: Id;
  tomogramId?: Id;
  tomogramVolumeId?: Id;
  coordinatesTomogramId?: Id;
};

export type IntegratedAnalyzeContext = {
  root?: {
    projectId?: Id;
    protocolId?: Id;
    outputName?: string | null;
    outputClass?: string | null;
  };
  links?: {
    tiltSeries?: IntegratedContextLink | null;
    ctf?: IntegratedContextLink | null;
    tomogram?: IntegratedContextLink | null;
    coordinates3d?: IntegratedContextLink | null;
  };
  summaries?: {
    tiltSeries?: Record<string, unknown> | null;
    ctf?: Record<string, unknown> | null;
    tomogram?: Record<string, unknown> | null;
    coordinates3d?: Record<string, unknown> | null;
  };
  relations?: {
    items?: IntegratedContextItemRelation[];
  };
};

export type TomogramReviewSchema = {
  id: number;
  setId: number;
  version: number;
  definition: Record<string, unknown>;
  revision: number;
  createdByUserId?: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type TomogramReviewSchemaPut = {
  definition: Record<string, unknown>;
  revision: number;
};

export type TomogramReview = {
  id: number;
  setId: number;
  scipionItemId: number;
  reviewed: boolean;
  values: Record<string, unknown>;
  comment?: string | null;
  schemaVersion: number;
  revision: number;
  reviewedByUserId?: number | null;
  reviewedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type TomogramReviewContext = {
  setId: number;
  schema: TomogramReviewSchema | null;
  progress: {
    total: number;
    reviewed: number;
  };
  reviews: Record<string, TomogramReview>;
};

export type TomogramReviewPatch = {
  reviewed: boolean;
  values: Record<string, unknown>;
  comment?: string | null;
  revision: number;
};

// ─────────────────────────────────────────────────────────────────────────────
// User (sharing / collaboration)
// ─────────────────────────────────────────────────────────────────────────────

export type TomogramReviewSubsetFilter = "all" | "pending" | "reviewed";

export type TomogramReviewCriteria = {
  qualities: string[];
  tags: string[];
  minimumTagCounts: Record<string, number>;
};

export type TomogramReviewSubsetRequest = {
  filter: TomogramReviewSubsetFilter;
  criteria?: TomogramReviewCriteria;
};

export type TomogramReviewSubsetResult = {
  success: boolean;
  status: number | "empty";
  outputName: string;
  createdTomograms: number;
  filter: TomogramReviewSubsetFilter;
  postgresqlStored: boolean;
  postgresqlSync?: unknown;
  message?: string;
};

export type ShareableUser = {
  id: Id;
  name: string;
  email?: string;
};


// ─────────────────────────────────────────────────────────────────────────────
// Project workflows / templates (predefined pipelines)
// ─────────────────────────────────────────────────────────────────────────────

export type WorkflowDescriptor = {
  /** Workflow identifier (index, db id, or slug). */
  id: Id;
  /** Human-friendly workflow name to display in the UI. */
  name: string;
  /** Short description explaining what this workflow does. */
  description?: string;
};


// ─────────────────────────────────────────────────────────────────────────────
// Settings
// ─────────────────────────────────────────────────────────────────────────────
/** Generic JSON settings payload (user/instance). */
export type SettingsObject = Record<string, unknown>;

export type UserSettings = {
  theme:
  | "system"
  | "light"
  | "dark";

  uiDensity:
  | "comfortable"
  | "compact";

  fontScale: number;

  language:
  | "en"
  | "es";

  timeZone: string;

  workflowViewMode:
  | "treeTb"
  | "treeLr"
  | "grid"
  | "table";

  graphMiniMapEnabled: boolean;
  graphFocusModeEnabled: boolean;

  protocolOutputThumbnailsEnabled:
  boolean;

  workflowsAutoRefreshSec: number;
};

export type UserSettingsPatch =
  Partial<UserSettings>;

export type InstanceSettings = {
  defaultQueueName: string;
  maxConcurrentRunsPerUser: number;
};


export type InstanceGpuResource = {
  index: number;
  name: string;
  memoryTotalBytes?: number | null;
};

export type InstanceResources = {
  hostAlias: string;
  hostname: string;
  fqdn: string;
  schedulerName: string;

  operatingSystem: string;
  architecture: string;
  cpuModel: string;

  physicalCores: number;
  logicalCores: number;
  ramTotalBytes: number;

  gpuCount: number;
  gpus: InstanceGpuResource[];
};

export type InstanceSettingsPatch = Partial<InstanceSettings>;

export type JobWorker = {
  name: string;
  kind?: "plugins" | "protocols" | null;
  queues: string[];
  online: boolean;
  state?: "online" | "offline" | "unresponsive";
  pid?: number | null;
  concurrency: number;
  active: number;
  reserved: number;
};

export type ActiveProtocolJob = {
  taskId: string;
  projectId: number;
  projectName?: string | null;
  protocolId: string;
  protocolClassName?: string | null;
  runMode: string;
  celeryState?: string | null;
  step?: string | null;
  protocolStatus: string;
  worker?: string | null;
  queue?: string | null;
  workerPid?: number | null;
  protocolPid?: number | null;
  jobIds: string[];
  startedAt?: string | null;
  elapsedSeconds?: number | null;
};

export type RecentProtocolJob = {
  projectId: number;
  projectName: string;
  protocolId: string;
  protocolClassName: string;
  status: string;
  runtimePid?: number | null;
  jobIds: string[];
  elapsedTimeSeconds?: number | null;
  createdAt: string;
  updatedAt?: string | null;
};

export type JobMonitoringOverview = {
  celeryAvailable: boolean;
  celeryError?: string | null;
  workers: JobWorker[];
  activeJobs: ActiveProtocolJob[];
  recentJobs: RecentProtocolJob[];
  refreshedAt: string;
};

export type NodePlugin = {
  pipName?: string | null;
  name?: string | null;
  pipVersion?: string | null;
};

export type NodeCapabilities = {
  hostname: string;
  error?: string | null;
  gpuCount: number;
  gpus: InstanceGpuResource[];
  plugins: NodePlugin[];
  // Its fast local disk for the protocols' temporary files, as that machine sees it (path null: none)
  scratch?: import("@/api/settings").NodeScratch;
};

export type NodeCapabilitiesList = {
  available: boolean;
  error?: string | null;
  nodes: NodeCapabilities[];
};

export type EnvironmentVariable = {
  name: string;
  value: string;
  default?: string;
  description?: string;
  source?: string;
  isDefault?: boolean;
  type?: string;
  isOverride?: boolean;
};

export type EnvironmentVariablesPatch = Record<string, string>;

/**
 * Host configuration for settings page.
 */
export type HostQueueParam = {
  variableName: string;
  value: string;
  label: string;
  help: string;
};

export type HostQueue = {
  name: string;
  params: HostQueueParam[];
};

export type HostSettings = {
  hostAlias: string;
  schedulerName: string;
  mandatory: boolean;
  parallelCommand: string;
  submitCommand: string;
  cancelCommand: string;
  checkCommand: string;
  jobDoneRegex: string;
  submitTemplate: string;
  queues: HostQueue[];
};

export type HostSettingsPatch = Partial<HostSettings>;


export type ProjectRuntimeHostQueueParam = {
  variableName: string;
  value: string;
  label: string;
  help: string;
};

export type ProjectRuntimeHostQueue = {
  name: string;
  params: ProjectRuntimeHostQueueParam[];
};

export type ProjectRuntimeHostSettings = {
  hostAlias?: string | null;
  schedulerName?: string | null;
  mandatory?: boolean;
  parallelCommand?: string | null;
  submitCommand?: string | null;
  cancelCommand?: string | null;
  checkCommand?: string | null;
  jobDoneRegex?: string | null;
  submitTemplate?: string | null;
  queues?: ProjectRuntimeHostQueue[];
};

export type ProjectRuntimeInstanceSettings = {
  defaultQueueName?: string | null;
  maxConcurrentRunsPerUser?: number;
};

export type ProjectEffectiveSettings = {
  projectId: Id;
  settings: {
    user?: Record<string, unknown> | null;
    instance?: ProjectRuntimeInstanceSettings | null;
    host?: ProjectRuntimeHostSettings | null;
  };
};

export type ProjectFetchOptions = {
  includeTableMetrics?: boolean;
};

export type ProjectServiceCapabilities = {
  projectEffectiveSettings?: boolean;
};

export function hasProjectEffectiveSettingsService(
  svc: ProjectService<any, any, any>,
): svc is ProjectService<any, any, any> & {
  fetchProjectEffectiveSettings: (projectId: Id) => Promise<ProjectEffectiveSettings>;
} {
  return typeof (svc as any)?.fetchProjectEffectiveSettings === "function";
}


//-────────────────────────────────────────────────────────────────────────────
// Protocol actions payloads
//-────────────────────────────────────────────────────────────────────────────
export type RenameProtocolPayload = {
  runName: string;
  comment?: string;
};

// ─────────────────────────────────────────────────────────────────────────────
// Protocol logs (dynamic channels)
// ─────────────────────────────────────────────────────────────────────────────

export type ProtocolLogChannel = {
  id: string;
  label: string;
  order?: number;
};

export type ProtocolLogChannelMeta = {
  label?: string;
  name?: string;
  title?: string;
  order?: number;
};

export type ProtocolLogChannelsResponse =
  | ProtocolLogChannel[]
  | { channels: ProtocolLogChannel[] }
  | Record<string, ProtocolLogChannelMeta>;

export type ProtocolLogOffsets = Record<string, number>;

export type ProtocolLogChunk = {
  text: string;
  offset: number;
  done?: boolean;
};

export type ProtocolLogSearchMatch = { offset: number; text: string };
export type ProtocolLogSearchResponse = {
  matches: ProtocolLogSearchMatch[];
  nextOffset: number;
  sizeBytes: number;
  done: boolean;
};
export type ProtocolLogSearchOptions = {
  startOffset?: number;
  maxMatches?: number;
  maxScanBytes?: number;
  signal?: AbortSignal;
};

export type ProtocolLogWindowResponse = {
  channel: string;
  content: string;
  startOffset: number;
  endOffset: number;
  sizeBytes: number;
};

export type ProtocolLogWindowOptions = {
  endOffset?: number;
  maxBytes?: number;
  signal?: AbortSignal;
};

export type ProtocolLogsChunkResponse = {
  chunks?: Record<string, ProtocolLogChunk>;
};

export type NextProtocolSuggestion = {
  protocolName: string;
  protocolClass: string;
  help?: string;
  installed?: string;
};

export type NextProtocolSuggestionsOptions = {
  signal?: AbortSignal;
};

// ─────────────────────────────────────────────────────────────────────────────
// Protocol tags (project-level tags + protocol assignments)
// ─────────────────────────────────────────────────────────────────────────────

export type ProtocolTag = {
  id: string;
  projectId?: Id;

  title: string;
  description?: string | null;
  color?: string | null;

  createdAt?: string;
  updatedAt?: string;
};

export type ProtocolTagCreatePayload = {
  title: string;
  description?: string | null;
  color?: string | null;
};

export type ProtocolTagUpdatePayload = {
  title?: string;
  description?: string | null;
  color?: string | null;
};

export type ProtocolTagIdsResult = {
  protocolId?: string;
  /** What the protocol has now, after the server dropped unknown ids. */
  tagIds: string[];
  /** Ids that were sent but are not tags of the project (deleted meanwhile). */
  ignoredTagIds: string[];
};

// ─────────────────────────────────────────────────────────────────────────────
// UI policies (project-level)
// ─────────────────────────────────────────────────────────────────────────────

export type ContextMenuVisibilityPolicy = {
  delete: boolean;
  nextSteps: boolean;
  open: boolean,
  browse: boolean,
  continue: boolean,
  duplicate: boolean,
  copyWorkflow: boolean,
  pasteWorkflow: boolean,
  export: boolean,
  manageTags: boolean,
  rename: boolean,
  reset: boolean,
  restart: boolean,
  selectFrom: boolean,
  selectTo: boolean,
  stop: boolean,
  upload: boolean,
};


//-────────────────────────────────────────────────────────────────────────────
// 2D Coordinates picking (for CTF, particle picking, etc.)
//-────────────────────────────────────────────────────────────────────────────
export type Coords2dMicrograph = {
  id: Id;
  index: number;
  fileName: string;
  label?: string;
  particles: number;
  updated?: boolean;
  width?: number | null;
  height?: number | null;
  thumbnailUrl?: string | null;
};

export type Coords2dPoint = {
  id: Id;
  x: number;
  y: number;
  micId: Id;
  score?: number | null;
  classLabel?: string | null;
  /** Picked by a classifier (e.g. Xmipp's supervised picker), not by hand. */
  kind?: "automatic" | null;
};

export type Coords2dMicrographsResult = {
  micrographs: Coords2dMicrograph[];
  totalMicrographs: number;
  totalPicks: number;
  boxSize?: number | null;
  /** False when the box size is fixed (e.g. by a trained picker). */
  boxSizeEditable?: boolean | null;
};

export type CreateCoords2dOutputPoint = {
  id?: Id;
  micId?: Id;
  x: number;
  y: number;
};

export type CreateCoords2dOutputMicrograph = {
  id: Id;
  coordinates: CreateCoords2dOutputPoint[];
};

export type CreateCoords2dOutputPayload = {
  boxSize?: number | null;
  outputName?: string | null;
  micrographs: CreateCoords2dOutputMicrograph[];
};

export type CreateCoords2dOutputResult = {
  success: boolean;
  outputName: string;
  totalCoordinates?: number;
  message?: string;
};

/** A run of a protocol that ended (finished, failed, aborted, or waiting for the user). */
export type ProtocolRunEvent = {
  projectId: number;
  projectName: string;
  protocolId: string;
  protocolClassName: string;
  label: string;
  /** "alert": micrographs of a streaming project started going past a monitor threshold.
   *  "account": a new account waits for activation (its projectId is 0). */
  status: "finished" | "failed" | "aborted" | "interactive" | "alert" | string;
  /** When the run ended; for an alert, when its first micrograph went past the threshold. */
  endedAt: string;
  /** For an alert, the threshold the micrographs go past. */
  threshold?: string;
  /** "notice": one of the user's notifications (its projectId is 0): the page it is about, its kind and id. */
  link?: string;
  kind?: string;
  notificationId?: number;
  /** For a failure notice, the AI assistant's explanation, when it gave one. */
  detail?: string;
};

export type ProtocolActivity = {
  /** The server time of this answer: pass it as "since" next time. */
  now: string;
  /** Protocols still running in the user's projects. */
  live: number;
  events: ProtocolRunEvent[];
};

/** The parameters a protocol was launched with, and who launched it. */
export type ProtocolLaunch = {
  id: number;
  mode: string;
  launchedAt: string;
  user: { id: number; name: string } | null;
  params: Record<string, unknown>;
};

/** A run in the project overview. */
export type ProjectOverviewRun = {
  protocolId: string;
  protocolClassName: string;
  label: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  /** How long it ran (still runs: so far); null without step times. */
  seconds: number | null;
  steps: number;
  stepsDone: number;
};

/** A project at a glance. */
/** An output marked as one of the project's final results (a star on its protocol). */
export type ProjectResult = {
  protocolId: string;
  outputName: string;
  note: string;
  label: string | null;
  className: string | null;
  status: string | null;
  markedBy: string | null;
  createdAt: string | null;
};

export type ProjectOverview = {
  /** The outputs marked as the project's final results. */
  results?: ProjectResult[];
  now: string;
  protocols: number;
  counts: Record<string, number>;
  /** Sum of the run times of the runs that ended. */
  computeSeconds: number;
  running: ProjectOverviewRun[];
  failed: ProjectOverviewRun[];
  recent: ProjectOverviewRun[];
  longest: ProjectOverviewRun[];
};

export type ProtocolDiskUsage = {
  protocolId: string;
  protocolClassName: string;
  label: string;
  status: string;
  bytes: number;
  files: number;
};

/** Disk usage of a project's protocols, counted in the background on the server. */
export type ProjectDiskUsage = {
  computedAt: string | null;
  totalBytes: number | null;
  protocols: ProtocolDiskUsage[];
  /** A count runs now: ask again in a moment. */
  computing: boolean;
};

/** One stage of a streaming chain: the output it follows and how fast it grows. */
export type StreamingMonitorStage = {
  stage: "movies" | "alignedMicrographs" | "micrographs" | "ctf" | "coordinates" | "particles" | "classes2d"
    | "tiltseriesmovies" | "tiltseries" | "ctftomo" | "aligned" | "tomograms" | "coordinates3d";
  setId: number;
  protocolId: string;
  protocolClassName: string;
  label: string;
  status: string;
  outputName: string;
  setClassName: string;
  items: number;
  maxItemId: number | null;
  /** The output is still open: more items come. */
  streaming: boolean;
  /** Items per minute over the last 10 minutes; null for 2D classes, made in rounds. */
  perMinute: number | null;
  trend: "up" | "down" | "steady" | null;
  /** Items of the stage before not processed here yet (micrographs, for coordinates and particles); null
   *  where it does not apply or is not counted yet. */
  behind: number | null;
  /** Coordinates and particles: how many micrographs they come from. */
  micrographs?: number;
  /** Coordinates and particles: still being counted (after the server restarted). */
  counting?: boolean;
  /** 2D classes: the particles classified so far. */
  particles?: number | null;
  /** How long the backlog takes to clear at the rate of the last minutes. */
  etaMinutes?: number;
  /** There is a backlog and nothing moved in the last minutes. */
  stalled?: boolean;
  /** When the stage last gave an item. */
  lastItemAt?: string | null;
  /** Items wait and the stage gave nothing for longer than maxStageStallMinutes: for how long. */
  stalledMinutes?: number;
  /** Coordinates: the micrographs the picker reads (e.g. those a CTF consensus kept), which it waits on. */
  pickedFrom?: { protocolId: string; label: string; outputName: string; items: number };
  /** 2D classes: the particles the classifier reads when a filter is in between, which it waits on. */
  classifiedFrom?: { protocolId: string; label: string; outputName: string; items: number };
  /** 3D coordinates: the tomograms that have some; ``behind`` is then the tomograms with none yet. */
  tomogramsPicked?: number;
  /** 3D coordinates: the side of the box of each particle, in pixels. */
  boxSize?: number | null;
};

/** The 2D classes of the stream, biggest first. ``version`` changes with them: it keys their images. */
export type StreamingMonitorClasses = {
  setId: number;
  protocolId: string;
  outputName: string;
  version: string | null;
  particles: number;
  classes: Array<{ id: number; particles: number; enabled: boolean }>;
};

export type StreamingMonitorThresholdName =
  | "minDefocus"
  | "maxDefocus"
  | "maxAstigmatism"
  | "maxResolution"
  | "maxFrameShift"
  | "maxTotalDrift"
  | "minParticles"
  | "minTilts"
  | "minAngleSpan"
  | "maxFailedCtfTilts"
  | "maxResidual"
  | "maxDoseDifference"
  | "maxMoviePauseMinutes"
  | "maxStageStallMinutes"
  | "maxTiltPauseMinutes"
  | "maxTiltSeriesStallMinutes";

/** Thresholds in A (minParticles: coordinates per micrograph); null raises no alert. */
export type StreamingMonitorThresholds = Record<StreamingMonitorThresholdName, number | null>;

/** One change of the limits a filter of the workflow judges with, asked for from the monitor. */
export type MonitorFilterChange = {
  version: number;
  limits: Partial<StreamingMonitorThresholds>;
  before: Partial<StreamingMonitorThresholds>;
  requestedBy: string;
  requestedAt: string;
};

/** A filter of the workflow that can apply some of the monitor's thresholds to what goes on to the next step. */
export type MonitorWorkflowFilter = {
  protocolId: string;
  label: string;
  className: string;
  kind: "ctf" | "drift";
  status: string;
  /** Only a running filter judges what comes; the others are changed in their own form. */
  running: boolean;
  /** It takes new limits while it runs; one started before it could takes them when it is continued. */
  takesLimits?: boolean;
  thresholds: StreamingMonitorThresholdName[];
  /** What it judges with now (or will, once it takes the limits sent); null: it does not judge by it. */
  limits: Partial<StreamingMonitorThresholds>;
  /** What else it rejects by, which the monitor does not change. */
  otherCriteria: string[];
  /** Limits sent that it has not taken yet. */
  pending: boolean;
  appliedAt: string | null;
  /** Newest first. */
  history: MonitorFilterChange[];
  /** After applying: sent, unchanged or notRunning. */
  result?: "sent" | "unchanged" | "notRunning";
};

/** The CTF of one micrograph and the drift of its movie. Values in A. */
export type StreamingMonitorPoint = {
  /** The CTF id, which is also its micrograph's. */
  id: number;
  time: string | null;
  micrographName?: string;
  enabled: boolean;
  failed?: boolean;
  defocusU?: number;
  defocusV?: number;
  astigmatism?: number;
  resolution?: number;
  fitQuality?: number;
  phaseShift?: number;
  totalDrift?: number;
  maxFrameShift?: number;
  /** Coordinates picked on the micrograph, once picked. */
  particles?: number;
  /** A movie of the dose analysis, as the dose plot draws it: its dose against the session median, in %. */
  doseDifference?: number;
  /** The thresholds this point goes past. */
  alerts: StreamingMonitorThresholdName[];
};

/** A refreshed window from the selected stream's unambiguous imported movie Set. */
export type StreamingMonitorExposures = {
  setId: number;
  ctfSetId: number | null;
  windowSize: number;
  points: Array<{
    id: number;
    importRowId: number;
    movieName: string;
    time: string | null;
    aligned: boolean;
    ctfReady: boolean;
    point: StreamingMonitorPoint | null;
  }>;
};

/** The live monitor of a project's stream; the series holds the points after the ones asked for. */
/** A stage with items waiting that gives nothing (see StreamingMonitorFlow). */
export type StreamingMonitorStalledStage = {
  stage: StreamingMonitorStage["stage"];
  protocolId: string;
  label: string;
  behind: number;
  minutes: number;
  protocolStatus: string;
};

/**
 * Whether the stream flows. The import closes its Set itself once its timeout passes with no new files (or
 * when told to stop): a closed import is a finished acquisition, never a stopped microscope.
 */
export type StreamingMonitorFlow = {
  /** active; paused: open import, no new items for maxMoviePauseMinutes; stopped: open import whose
   *  protocol does not run; finished: closed import. */
  acquisition: "active" | "paused" | "stopped" | "finished";
  /** What the acquisition's items are (movies, micrographs, tilt series)… */
  unit: "movies" | "micrographs" | "tilt series";
  /** …and what comes: the tilts of a tilt series come one by one. */
  activityUnit: "movies" | "micrographs" | "tilts";
  items: number;
  protocolId: string;
  label: string;
  lastItemAt: string | null;
  idleMinutes?: number;
  /** Paused: how long the import still waits before it closes on its own. */
  importClosesInMinutes?: number;
  finishedAt?: string | null;
  protocolStatus?: string;
  stalled: StreamingMonitorStalledStage[];
  /** Finished, and every stage closed. */
  complete: boolean;
};

/**
 * One acquisition of a project: an import (of movies or micrographs, of tilt series or their movies). The
 * monitor follows the branch of one of them: the import and everything made from it.
 */
export type StreamingMonitorAcquisition = {
  setId: number;
  /** What it imports: movies, micrographs, tilt series or their movies. */
  stage: "movies" | "micrographs" | "tiltseries" | "tiltseriesmovies";
  protocolId: string;
  label: string;
  /** How its protocol is doing (running, finished…), for the colour beside its number. */
  status?: string;
  outputName: string;
  items: number;
  /** Still open: more items come. */
  streaming: boolean;
  lastItemAt: string | null;
};

export type StreamingMonitor = {
  now: string;
  streaming: boolean;
  /** The acquisitions of the project, and the one whose branch the answer follows. */
  acquisitions: StreamingMonitorAcquisition[];
  acquisitionSetId: number | null;
  stages: StreamingMonitorStage[];
  flow: StreamingMonitorFlow | null;
  /** The micrographs of the branch: the aligner's and what each filter kept or left out. */
  micrographsOutputs?: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  /** The CTFs made from the followed micrographs when chosen; else every one of the branch. */
  ctfOutputs: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  /** The pickings the monitor could follow (it follows the one that goes furthest unless told). */
  coordinatesOutputs: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  /** The particles made from the followed picking, the nearest first (its extraction, then a screening…). */
  particlesOutputs?: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  /** The 2D classifications of the followed particles (the monitor follows the nearest unless told). */
  classesOutputs: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  thresholds: StreamingMonitorThresholds;
  exposures?: StreamingMonitorExposures | null;
  series: {
    setId: number | null;
    /** What the points come from: the CTF output, or before there is one the micrographs (drift only). */
    kind: "ctf" | "micrographs" | null;
    /** The points the caller had belong to an output that was rebuilt: drop them. */
    reset: boolean;
    /** The cursor to send back as afterRowId: the order rows were written in, not micrograph ids. */
    lastRowId: number | null;
    /** More points wait: ask again at once. */
    more: boolean;
    points: StreamingMonitorPoint[];
  };
  classes: StreamingMonitorClasses | null;
  /** The project has tilt series: the monitor also has a tomography view. */
  tomography: boolean;
  /** The dose of the movies a dose analysis measured since the caller's dose cursor; key null without one. */
  dose: {
    /** The dose analysis followed (its protocol): another one means reading everything again. */
    key: string | null;
    label: string | null;
    reset: boolean;
    lastRowId: number | null;
    more: boolean;
    points: StreamingMonitorDosePoint[];
  };
  /** Coordinates per micrograph id that changed since the caller's picking cursor. */
  picking: {
    setId: number | null;
    reset: boolean;
    lastRowId: number | null;
    complete: boolean;
    counts: Record<string, number>;
    /** The coordinates output followed, to read and draw its particles; null without picking. */
    protocolId?: string | null;
    outputName?: string | null;
    boxSize?: number | null;
  };
};

/** One tilt series of a tomography stream. Values in A (defocus, astigmatism, resolution), degrees, e/A2 and
 *  px (residual of the fiducial alignment). */
export type TomoMonitorTiltSeries = {
  id: number;
  tsId: string;
  time: string | null;
  enabled: boolean;
  tilts: number;
  /** All its tilt images arrived. */
  complete: boolean;
  enabledTilts?: number;
  angleMin?: number;
  angleMax?: number;
  dose?: number;
  ctfTilts?: number;
  failedCtfTilts?: number;
  defocusU?: number;
  defocusV?: number;
  astigmatism?: number;
  resolution?: number;
  aligned: boolean;
  residual?: number;
  /** Its tomogram in the followed tomograms output. */
  tomogramId?: number;
  /** The coordinates the followed 3D picking has on its tomogram. */
  particles?: number;
  alerts: StreamingMonitorThresholdName[];
};

/** The live monitor of a project's tomography stream. */
export type TomoMonitor = {
  now: string;
  streaming: boolean;
  acquisitions: StreamingMonitorAcquisition[];
  acquisitionSetId: number | null;
  stages: StreamingMonitorStage[];
  flow: StreamingMonitorFlow | null;
  tiltSeriesOutputs: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  /** What each later stage could follow, made from the choice before it, the nearest first. */
  ctfOutputs?: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  alignedOutputs?: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  tomogramsOutputs?: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  pickingOutputs?: Array<{ setId: number; protocolId: string; label: string; outputName: string; status?: string }>;
  tomograms: { setId: number; protocolId: string; outputName: string } | null;
  thresholds: StreamingMonitorThresholds;
  tiltSeries: TomoMonitorTiltSeries[];
};

/** One tilt image of a tilt series, with its CTF, its alignment and the fiducial residual on it. */
export type TomoMonitorTilt = {
  acqOrder: number;
  angle?: number;
  dose?: number;
  enabled: boolean;
  ctfFailed?: boolean;
  defocusU?: number;
  defocusV?: number;
  resolution?: number;
  shiftX?: number;
  shiftY?: number;
  rotation?: number;
  alignedEnabled?: boolean;
  residual?: number;
};

export type TomoMonitorQuery = {
  tsSetId?: number | null;
  acquisitionSetId?: number | null;
  /** What to follow at each later stage, among what was made from the choice before it. */
  ctfSetId?: number | null;
  alignedSetId?: number | null;
  tomogramsSetId?: number | null;
  pickingSetId?: number | null;
};

export type StreamingMonitorQuery = {
  qualityWindowSize?: number;
  /** The acquisition whose branch to follow; by default the open one that received something last. */
  acquisitionSetId?: number | null;
  /** The micrographs to follow (the aligner's, or what a filter kept); those the CTF read by default. */
  micrographsSetId?: number | null;
  ctfSetId?: number | null;
  coordinatesSetId?: number | null;
  /** The particles to follow among those made from the picking; its extraction by default. */
  particlesSetId?: number | null;
  classesSetId?: number | null;
  afterSetId?: number | null;
  afterRowId?: number | null;
  afterPickSetId?: number | null;
  afterPickRowId?: number | null;
  afterDoseKey?: string | null;
  afterDoseRowId?: number | null;
};

/** The dose a dose analysis measured on one movie. */
export type StreamingMonitorDosePoint = {
  /** The movie id. */
  id: number;
  time: string | null;
  movieName?: string;
  /** Mean dose per frame, in e/A2. */
  meanDose: number;
  /** How far it is from the median dose of the session, in %. */
  doseDifference: number;
  /** The analysis discarded the movie. */
  discarded: boolean;
  alerts: StreamingMonitorThresholdName[];
};

/** A fingerprint of what the project graph shows. */
export type ProjectRevision = {
  revision: string;
  protocols: number;
};

/** A protocol's session of Xmipp's particle picker (desktop-compatible files). */
export type PickingSession = Coords2dMicrographsResult & {
  protocolClassName: string;
  mode: string;
  autopickPercent: number;
  templatesNum?: number;
  templatesReady?: boolean;
  micrographs: Array<Coords2dMicrograph & {
    manualParticles: number;
    automaticParticles: number;
    state: string;
  }>;
};

/** A running picking protocol waiting for its picker in the web. */
export type OpenPickingSession = {
  protocolId: number;
  /** One per launch of the protocol. */
  sessionId: string;
  kind: "xmipp-picking";
  label: string;
};

/** Settings of a picking session (as config.xmd keeps them). */
export type PickingSettings = {
  particleSize?: number;
  /** Templates the picked particles are averaged into (Xmipp's default is 1). */
  templatesNum?: number;
  /** Percentage of each micrograph the automatic picking explores. */
  autopickPercent?: number;
};

/** Where a picked particle goes once centered on the templates. */
export type PickingPickResult = {
  x: number;
  y: number;
  centered: boolean;
  /** Templates filled so far (manual mode), null otherwise. */
  templatesFilled: number | null;
  templatesReady: boolean;
};

export type PickingParticles = {
  /** Manual and (not rejected) automatic particles. */
  coordinates: Coords2dPoint[];
  state: string;
  threshold: number;
  automaticTotal: number;
};

export type ProtocolRelationCandidatesPayload = {
  protocolClassName: string;
  paramName: string;
  formValues: Record<string, any>;
};

export type ProtocolRelationCandidatesResult = {
  paramName: string;
  relationName: string;
  values: string[];
};

// ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Wizards support (protocols that can launch a multi-step form instead of the regular parameter form)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * How metadata images are drawn: as stored ("original"), or, for class
 * representatives, enhanced; 3D classes then show a lit surface ("enhanced"),
 * a projection or their central slice.
 */
// enhanced*: class representatives; volume-*: any volume (maps, tomograms, masks).
export type MetadataContrastMode =
  | "original"
  | "enhanced" | "enhanced-projection" | "enhanced-slice"
  | "volume-surface" | "volume-projection" | "volume-slice";

export type RunProtocolViewerWizardPayload = {
  viewerId: string;
  values: ProtocolViewerActionValues;
  paramName: string;
  wizardId: string;
  answers: Record<string, unknown>[];
  preview?: { step: number; item: number; values: Record<string, number> } | null;
  /** The output (or one item of it) a viewer of objects shows. */
  target?: { outputName: string; itemId: string | number | null };
};

export type RunProtocolWizardPayload = {
  protocolId: Id | null;
  protocolClassName: string | null;
  paramName: string;
  wizardId: string;
  formValues: Record<string, unknown>;
  /** Answers to the wizard's dialogs, in the order they open. */
  answers: Record<string, unknown>[];
  /** Images of the open preview dialog for these values, instead of its answer. */
  preview?: { step: number; item: number; values: Record<string, number> } | null;
};


//─────────────────────────────────────────────────────────────────────────────
// External viewers support (e.g., Imod, ChimeraX, etc.) — launched from 
// protocol actions or output previews
//─────────────────────────────────────────────────────────────────────────────

export type ExternalViewerDescriptor = {
  id: string;
  label: string;
  className?: string | null;
  moduleName?: string | null;
  available: boolean;
  reason?: string | null;
  /** The viewer has a form (e.g. to choose PyMol or ChimeraX): it opens as a form of the web. */
  formViewerId?: string | null;
};

export type ExternalViewerListOptions = AuthenticatedRequestOptions & {
  objectId?: Id;
  objectKind?: string;
};

export type ExternalViewerLaunchPayload = {
  objectId?: Id;
  objectKind?: string;
  params?: Record<string, unknown>;
  /** Run it on the server and show its window in the browser. */
  inBrowser?: boolean;
};

export type ExternalViewerLaunchResult = {
  success: boolean;
  viewerId: string;
  message?: string | null;
  pid?: number | null;
  data?: unknown;
  /** Where the browser shows it, when it was opened in the browser. */
  display?: import("@/api/remoteDisplays").RemoteDisplay | null;
};


//─────────────────────────────────────────────────────────────────────────────
// Protocol export (for sharing or external analysis)
//─────────────────────────────────────────────────────────────────────────────

export type ResolveBrowserPathsResult = {
  rootAbs?: string;
  startPath?: string;
  protocolRoot?: string;
  /** The project folder, absolute (when browsing for a project). */
  projectRootAbs?: string | null;
  /** The only folders the user may browse, when limited (the project and the data folders). */
  allowedRoots?: string[] | null;
  /** Among them, the data folders (offered as shortcuts). */
  dataRoots?: string[] | null;
};

/**
 * Where the file browser looks: inside the project (default), or the whole
 * filesystem, read only (the files a protocol form points to, e.g. imports).
 */
export type BrowseScope = "project" | "filesystem";
export type BrowseOptions = { scope?: BrowseScope; signal?: AbortSignal };

export type ExportProtocolsRequestPayload = {
  protocolIds: Id[];
  directoryPath: string;
  filename: string;
};

export type ExportProtocolsResult = {
  success: boolean;
  path: string;
  filename: string;
  size?: number;
  mimeType?: string;
  protocolIds?: Array<Id>;
};

export type WorkflowExportRequestPayload = {
  protocolIds: Id[];
  includeUpstream?: boolean;
};

export type WorkflowExportResult = {
  sourceProjectId: Id;
  sourceProjectName?: string;
  protocolIds: Id[];
  workflow: unknown;
  scipionWeb?: {
    format?: string;
    version?: number;
    requiredPluginNames?: string[];
    protocolPlugins?: Array<{
      protocolId?: string;
      className?: string;
      pluginName?: string;
    }>;
    exportedAt?: string;
  };
  summary?: {
    protocolCount?: number;
    requiredPluginNames?: string[];
  };
};

export type WorkflowImportRequestPayload = {
  workflow: unknown;
  mode?: "append";
  sourceProjectId?: Id;
  sourceProjectName?: string;
};

export type WorkflowImportResult = {
  status: number;
  errors: string[];
  workflow?: unknown[];
  created?: Array<{
    sourceId?: Id;
    newId: Id;
  }>;
  protocolsCount?: number;
  dependenciesCount?: number;
  // Protocols of the workflow that could not be made here (left out) and what lost an input with them
  leftOutWarning?: string;
};

export type WorkflowFileInspection = {
  path: string;
  fileName: string;
  scipionWebWrapped: boolean;
  protocolsCount?: number | null;
  requiredPluginNames: string[];
  missingPluginNames: string[];
  // Each missing plugin with the package that installs it
  missingPlugins?: { name: string; pipName: string | null }[];
  // It says which plugins it needs; if not, a warning to migrate it and the protocols this installation does not know
  declaresPlugins?: boolean;
  designWarning?: string;
  unknownProtocolClasses?: string[];
  canLoad: boolean;
  disabledReason?: string;
  // Protocols that cannot be made here and are left out when it loads, and what loses an input with them
  leftOutWarning?: string;
};

export type WorkflowFileImportResult = WorkflowImportResult & {
  fileName?: string;
  requiredPluginNames?: string[];
};

export type WriteRemoteFilePayload = {
  path: string;
  content: string;
  mimeType?: string;
};

export type WriteRemoteFileResult = {
  success: boolean;
  path: string;
  size?: number;
  mimeType?: string;
};


// ─────────────────────────────────────────────────────────────────────────────
// Protocol workflows launch / execution options
// ─────────────────────────────────────────────────────────────────────────────  

export type ProtocolWorkflowExecutionMode = "continue" | "restart";
export type ProtocolWorkflowExecutionScope = "single" | "all";

export type ProtocolWorkflowAffectedProtocol = {
  protocolId: string;
  runName: string;
  status: string;
  level: number;
  active: boolean;
};

export type ProtocolWorkflowExecutionPreflight = {
  protocolId: string;
  mode: ProtocolWorkflowExecutionMode;
  requiresConfirmation: boolean;
  selectedProtocol?: ProtocolWorkflowAffectedProtocol | null;
  affectedProtocols: ProtocolWorkflowAffectedProtocol[];
  activeProtocolIds: string[];
};



// ─────────────────────────────────────────────────────────────────────────────
// ProjectService interface
// ─────────────────────────────────────────────────────────────────────────────  


/**
 * Optional generics to let consumers specify concrete return shapes.
 * - TProject: shape of a single project
 * - TProjectList: shape of the projects list (array or paginated object)
 * - TProtocol: shape of a single protocol / protocol details
 */
export interface ProjectService<
  TProject = any,
  TProjectList = any,
  TProtocol = any
> {

  /**
   * Generic authenticated resources
  */
  resolveBackendUrl(raw?: string | null): string | null;

  fetchJsonUrl(
    url: string,
    opts?: AuthenticatedRequestOptions,
  ): Promise<any>;

  /** The thumbnails of a project, from the database (never loads the project). */
  fetchProjectThumbnails?(projectId: Id, opts?: ProjectThumbnailListOptions): Promise<ProjectThumbnailList>;
  /** A fingerprint of the project graph, to tell cheaply whether it changed elsewhere. */
  fetchProjectRevision?(projectId: Id): Promise<ProjectRevision>;
  fetchProjectOverview?(projectId: Id): Promise<ProjectOverview>;
  fetchProjectResults?(projectId: Id): Promise<ProjectResult[]>;
  changeProjectResult?(projectId: Id, protocolId: string, outputName: string, marked: boolean,
                       note?: string): Promise<ProjectResult[]>;
  fetchStreamingMonitor?(projectId: Id, query?: StreamingMonitorQuery): Promise<StreamingMonitor>;
  fetchTomoMonitor?(projectId: Id, query?: TomoMonitorQuery): Promise<TomoMonitor>;
  fetchTomoMonitorTiltSeries?(projectId: Id, tsId: string, query?: { tsSetId?: number | null }): Promise<{ tsId: string; tilts: TomoMonitorTilt[] }>;
  /** The central slice of one tomogram of the tomography stream. */
  fetchTomoMonitorSliceObjectUrl?(projectId: Id, setId: number, itemId: number,
    opts?: { size?: number; signal?: AbortSignal }): Promise<ObjectUrlResult>;
  /** Replaces all thresholds; omitted limits return to server defaults. */
  saveStreamingMonitorThresholds?(
    projectId: Id,
    thresholds: Partial<StreamingMonitorThresholds>,
  ): Promise<StreamingMonitorThresholds>;
  /** The filters of the workflow that can apply the monitor's thresholds. */
  fetchMonitorWorkflowFilters?(projectId: Id): Promise<MonitorWorkflowFilter[]>;
  /** The running filters judge what comes from now on with the project's thresholds. */
  applyMonitorThresholdsToWorkflow?(projectId: Id): Promise<MonitorWorkflowFilter[]>;
  fetchProtocolLaunches?(projectId: Id, protocolId: Id): Promise<ProtocolLaunch[]>;
  fetchProjectDiskUsage?(projectId: Id, opts?: { refresh?: boolean }): Promise<ProjectDiskUsage>;
  /** Runs of the user's projects that ended since the previous call (none on a first call). */
  fetchProtocolActivity?(since?: string | null): Promise<ProtocolActivity>;

  /** A thumbnail image as an object URL, waiting while it is drawn; null when it has none. */
  fetchThumbnailImageObjectUrl?(url: string, opts?: { signal?: AbortSignal }): Promise<string | null>;

  fetchBlobObjectUrl(
    url: string,
    opts?: AuthenticatedRequestOptions,
  ): Promise<string>;

  // ─────────────────────────────────────────────────────────────────────────────
  // System version and updates
  // ─────────────────────────────────────────────────────────────────────────────

  fetchSystemVersion(): Promise<SystemVersionInfo>;

  fetchSystemUpdateCheck(): Promise<SystemUpdateCheck>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Project thumbnails
  // ─────────────────────────────────────────────────────────────────────────────

  fetchProjectThumbnailItems(
    projectId: Id,
    opts?: ProjectThumbnailItemsOptions,
  ): Promise<ProjectThumbnailGroup[]>;

  fetchProjectThumbnailObjectUrl(
    projectId: Id,
    opts?: ProjectThumbnailObjectUrlOptions,
  ): Promise<string>;

  fetchProtocolOutputThumbnails: (
    projectId: Id,
    opts: ProtocolOutputThumbnailsOptions,
  ) => Promise<ProtocolOutputThumbnailsResponse>;


  /**
   * List projects. It can return an array or a paginated object.
   * Components should normalize the result.
   */
  fetchList(): Promise<TProjectList>;

  /** Get project by id or name. */
  fetchProject(projectId: Id, opts?: ProjectFetchOptions): Promise<TProject>;

  /** Get protocol details by project/protocol ids. */
  fetchProtocolDetails(projectId: Id, protocolId: Id): Promise<TProtocol>;

  /** Read-only, protocol-scoped viewer discovery. */
  fetchProtocolViewerCandidates?: (projectId: Id, protocolId: Id) => Promise<ProtocolViewerCandidatesResponse>;

  /** Explicit trusted-plugin inspection only; never call on mount. */
  fetchProtocolViewerRuntimePreview?: (
    projectId: Id, protocolId: Id, viewerId: string, opts?: {signal?: AbortSignal; target?: ProtocolViewerTarget},
  ) => Promise<ProtocolViewerRuntimePreview>;

  /** Run a wizard of a viewer's form (e.g. a color scale); replies as runProtocolWizard. */
  runProtocolViewerWizard?: (
    projectId: Id, protocolId: Id, payload: RunProtocolViewerWizardPayload,
  ) => Promise<unknown>;

  /** The protocol's summary (the desktop Summary tab): its lines and the objects they link to. */
  fetchProtocolSummary?: (projectId: Id, protocolId: Id) => Promise<ProtocolSummary>;

  /** Why a failed protocol failed ({failed: false} for one that did not). */
  fetchProtocolFailure?: (projectId: Id, protocolId: Id) => Promise<ProtocolFailure>;

  /** The actions a running protocol offers (the desktop context menu): STOP STREAMING, APPROVE CHECKPOINT… */
  fetchProtocolRunActions?: (projectId: Id, protocolId: Id) => Promise<string[]>;

  /** Run one of them: it leaves the file the running protocol looks for. */
  runProtocolRunAction?: (projectId: Id, protocolId: Id, action: string) => Promise<void>;

  /** Run one viewer action (the desktop "eye") with the current form values. */
  runProtocolViewerAction?: (
    projectId: Id, protocolId: Id, viewerId: string, action: string,
    values: ProtocolViewerActionValues,
    opts?: {signal?: AbortSignal; target?: ProtocolViewerTarget; inBrowser?: boolean},
  ) => Promise<ProtocolViewerActionResponse>;

  fetchProtocolRuntimeSummaries?: (projectId: Id, protocolIds: Id[],) => Promise<ProtocolRuntimeSummary[]>;

  /** Get "new protocol" details by class within a project. */
  fetchNewProtocolDetails(projectId: Id, protocolClass: string): Promise<TProtocol>;

  /** Create a new project. */
  createProject(payload: ProjectPayload): Promise<TProject>;

  /** Import an existing project from a filesystem location. */
  importProject(payload: ImportProjectPayload): Promise<TProject>;

  /** Rename a project (and optionally update description). */
  renameProject(id: Id, newName: string, newDescription?: string): Promise<TProject>;

  /** Delete a project by id. */
  deleteProject(id: Id): Promise<void | { success: boolean }>;

  /** Load all protocols for a project. */
  loadProtocols(projectId: Id): Promise<TProtocol[] | any>;

  /** Load the protocol steps. */
  fetchProtocolSteps(projectId: Id, protocolId: Id): Promise<ProtocolStep[]>;

  /** Update one protocol step status. */
  updateProtocolStepStatus(
    projectId: Id,
    protocolId: Id,
    stepIndex: number,
    status: ProtocolStepStatus,
  ): Promise<ProtocolStep>;

  /**
  * List predefined workflows / pipelines available for a project.
  * Backend may filter them by project type, owner, or permissions.
  */
  fetchWorkflows(): Promise<WorkflowDescriptor[] | any>;

  loadWorkflow(
    projectId: string | number,
    payload: loadWorkflowPayload,
  ): Promise<any>;

  inspectWorkflowFile(
    path: string,
  ): Promise<WorkflowFileInspection>;

  importWorkflowFile(
    projectId: Id,
    path: string,
  ): Promise<WorkflowFileImportResult>;

  /** Execute a protocol with given params. */
  executeProtocol(
    projectId: Id,
    protocolId: Id,
    protocolClassName: string,
    params: Record<string, unknown>,
    mode?: string
  ): Promise<TProtocol>;

  /** Save protocol parameters without executing. */
  saveProtocol(
    projectId: Id,
    protocolId: Id,
    protocolClassName: string,
    params: Record<string, unknown>
  ): Promise<TProtocol>;

  /** Protocol actions */
  renameProtocol(
    projectId: Id,
    protocolId: Id,
    payload: RenameProtocolPayload,
  ): Promise<TProtocol>;
  duplicateProtocol(
    projectId: Id,
    items: { id: string; name?: string }[],
  ): Promise<TProtocol>;
  deleteProtocol(projectId: Id, protocolIds: string[]): Promise<TProtocol>;
  restartAll(projectId: Id, protocolId: Id): Promise<TProject>;
  continueAll(projectId: Id, protocolId: Id): Promise<TProject>;
  resetFrom(projectId: Id, protocolId: Id): Promise<TProject>;
  stopProtocol(projectId: Id, ids: string[]): Promise<TProject>;
  resolveBrowserPaths(projectId: Id, protocolId: Id, opts?: BrowseOptions): Promise<ResolveBrowserPathsResult>;
  listRemoteDirectory(projectId: Id, protocolId: Id, path: string, opts?: BrowseOptions): Promise<any[]>;
  previewRemoteEntry(projectId: Id, protocolId: Id, path: string, opts?: BrowseOptions): Promise<any | null>;
  buildProtocolDownloadUrl(
    projectId: string,
    protocolId: string,
    path: string,
    inline: boolean,
    opts?: BrowseOptions,
  ): string;
  fetchProtocolInlinePreviewBlob(
    projectId: string,
    protocolId: string,
    path: string
  ): Promise<{ blob: Blob; meta: any }>;
  /** A short-lived signed link to download one file with the browser's download manager. */
  createProtocolDownloadLink?(projectId: Id, protocolId: Id, path: string, opts?: BrowseOptions): Promise<string>;
  /** Upload a file from the user's computer into the project's Uploads folder (in chunks, resumable). */
  uploadProjectFile?(projectId: Id, file: File, opts?: UploadOptions): Promise<UploadedFile>;
  fetchOutputPreview(
    projectId: string,
    protocolId: string,
    path: string,
    opts?: { table?: string; signal?: AbortSignal }
  ): Promise<any>;


  getNextProtocolSuggestions(
    projectId: Id,
    protocolId: Id,
    opts?: NextProtocolSuggestionsOptions
  ): Promise<NextProtocolSuggestion[]>;

  getProtocolWorkflowExecutionPreflight(
    projectId: Id,
    protocolId: Id,
    mode: ProtocolWorkflowExecutionMode): Promise<ProtocolWorkflowExecutionPreflight>;
  executeProtocolWorkflow(
    projectId: Id,
    protocolId: Id,
    protocolClassName: string,
    params: Record<string, unknown>,
    mode: ProtocolWorkflowExecutionMode,
    scope: ProtocolWorkflowExecutionScope): Promise<TProject>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (FSCs)
  // ─────────────────────────────────────────────────────────────────────────────
  fetchFscRows(projectId: Id, protocolId: Id, outputName: string): Promise<FscPoint[]>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (Volumes) — used by the "Analyze Results" viewer.
  // ─────────────────────────────────────────────────────────────────────────────

  /**
  * Ask the backend whether an output should be handled by an external viewer (e.g., Flask).
  * If handled is true, the frontend should not open the React modal and should open the returned url instead.
  */
  resolveAnalyzeViewer(
    ctx: AnalyzeViewerResolveContext
  ): Promise<AnalyzeViewerResolveDecision>;


  fetchIntegratedAnalyzeContext(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    opts?: AuthenticatedRequestOptions,
  ): Promise<IntegratedAnalyzeContext | null>;

  fetchTomogramReviewContext(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    opts?: AuthenticatedRequestOptions,
  ): Promise<TomogramReviewContext>;

  saveTomogramReviewSchema(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    payload: TomogramReviewSchemaPut,
  ): Promise<TomogramReviewSchema>;

  saveTomogramReview(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    scipionItemId: Id,
    payload: TomogramReviewPatch,
  ): Promise<TomogramReview>;


  createTomogramReviewSubset(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    payload: TomogramReviewSubsetRequest,
  ): Promise<TomogramReviewSubsetResult>;

  /** Optional for external/embedded ProjectService implementations. */
  listPointerSelectableSetItemsPage?(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    options?: PointerSelectableSetItemsOptions,
  ): Promise<PointerSelectableSetItemsPage>;

  listOutputVolumes(
    projectId: Id,
    protocolId: Id,
    outputName: string
  ): Promise<VolumeListItem[]>;

  getVolumeInfo(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id
  ): Promise<VolumeInfo>;

  getVolumeHistogram(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    opts?: VolumeHistogramOptions
  ): Promise<VolumeHistogram>;

  buildVolumeSliceUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    sliceIndex: number,
    opts?: VolumeSliceOptions
  ): Promise<string>;

  fetchVolumeSliceObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    sliceIndex: number,
    opts?: VolumeSliceOptions
  ): Promise<VolumeSliceObjectUrl>;

  /** Render several volume slices (possibly across axes) in one request, for prefetching. */
  fetchVolumeSlicesBatch(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    opts: VolumeSliceBatchOptions,
  ): Promise<VolumeSliceBatchResult>;

  getVolumeSurfaceMesh(
    projectId: string | number,
    protocolId: string | number,
    outputName: string,
    volumeId: string | number,
    opts?: VolumeSurfaceMeshOptions,
  ): Promise<VolumeSurfaceMesh>;

  /** The maps of the project, e.g. to color a surface by a local resolution map. */
  fetchProjectVolumeOutputs?(projectId: Id): Promise<ProjectVolumeOutput[]>;
  fetchProjectProjectionAlignedSets?(projectId: Id): Promise<ProjectionAlignedSet[]>;
  fetchAngularDistribution?(projectId: Id, protocolId: Id, outputName: string, regions?: number): Promise<AngularDistribution>;
  fetchProjectAtomicModels?(projectId: Id): Promise<ProjectAtomicModel[]>;
  fetchOutputAtomicModels?(projectId: Id, protocolId: Id, outputName: string): Promise<OutputAtomicModel[]>;
  fetchAtomicModelAlone?(projectId: Id, protocolId: Id, outputName: string, itemId?: string | null): Promise<AtomicModelAlone>;
  fetchAtomicModelForVolume?(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    model: { protocolId: string; outputName: string; itemId?: string | null },
  ): Promise<AtomicModelForMap>;
  fitAtomicModelToMap?(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    model: { protocolId: string; outputName: string; itemId?: string | null },
    steps: NonNullable<AtomicModelMove["steps"]>,
    part: AtomicModelPartRef,
    level: number | null,
  ): Promise<AtomicModelMapFit>;
  saveAtomicModelFit?(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    model: { protocolId: string; outputName: string; itemId?: string | null },
    move: AtomicModelMove,
    name: string,
  ): Promise<{ protocolId: string; label: string }>;

  getVolumeData3d(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    volumeId: Id,
    opts?: VolumeData3dOptions
  ): Promise<VolumeData3d>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (Coordinates 3D + linked tomograms)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * List tomograms associated with a SetOfCoordinates3D output.
   * Each entry can optionally point to the underlying tomogram volume.
   */
  listCoords3dTomograms(
    projectId: Id,
    protocolId: Id,
    coordsOutputName: string
  ): Promise<Coordinates3dTomogram[]>;

  /**
   * Fetch all 3D coordinates for a given tomogram within a SetOfCoordinates3D.
   */
  fetchCoords3dForTomogram(
    projectId: Id,
    protocolId: Id,
    coordsOutputName: string,
    tomoId: Id
  ): Promise<Coordinates3dTomogramPoints>;

  /**
   * Fetch a tomogram slice (image) associated with a SetOfCoordinates3D tomogram.
   * This mirrors the volume slice API but targeted to tomograms linked to coords.
   */
  fetchCoords3dTomogramSliceObjectUrl(
    projectId: Id,
    protocolId: Id,
    coordsOutputName: string,
    tomoId: Id,
    sliceIndex: number,
    opts?: {
      axis?: "z" | "y" | "x";
      cmap?: string;
      normalize?: "minmax" | "zscore" | "none";
      scale?: number;
      format?: "png" | "webp" | "jpeg";
      thumb?: number;
      fast?: boolean;
      quality?: number;
      signal?: AbortSignal;
    }
  ): Promise<VolumeSliceObjectUrl>;

  /** The tomogram of a SetOfCoordinates3D reduced for the browser to cut its slices. */
  fetchCoords3dTomogramVolume(
    projectId: Id,
    protocolId: Id,
    coordsOutputName: string,
    tomoId: Id,
    opts?: { maxVoxels?: number; signal?: AbortSignal },
  ): Promise<TomogramVolumeStack>;

  fetchCoords3dTomogramGallery(
    projectId: Id,
    protocolId: Id,
    coordsOutputName: string,
    tomoId: Id,
    payload: Coordinates3dGalleryRequest,
    opts?: AuthenticatedRequestOptions,
  ): Promise<Coordinates3dGalleryResult>;

  /**
 * Create a new SetOfCoordinates3D output from an edited point list for a given tomogram.
 * `coordsOutputName` is the source output currently being edited/viewed.
 */
  createCoords3dOutputFromPoints(
    projectId: Id,
    protocolId: Id,
    coordsOutputName: string,
    payload: any,
  ): Promise<CreateCoords3dOutputFromPointsResult>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (Metadata tables + thumbnails)
  // ─────────────────────────────────────────────────────────────────────────────

  fetchOutputMetadataTables(
    projectId: Id,
    protocolId: Id,
    outputName: string
  ): Promise<MetadataTableInfo[]>;

  fetchMetadataTableSchema(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string
  ): Promise<MetadataTableSchema>;

  fetchMetadataTablePage(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    opts?: {
      page?: number;
      pageSize?: number;
      sortBy?: string;
      asc?: boolean;
      selectionOnly?: boolean;
    }
  ): Promise<MetadataPage>;

  exportMetadataTable(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    opts?: {
      format?: "csv" | "xlsx";
      selectionOnly?: boolean;
      ids?: number[];
    }
  ): Promise<Blob>;

  fetchMetadataTableWindow(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    opts?: {
      signal?: AbortSignal;
      offset?: number;
      limit?: number;
      selectionOnly?: boolean;
      sortBy?: string;
      asc?: boolean;
    }
  ): Promise<{
    offset: number;
    limit: number;
    totalRows: number;
    rows: MetadataRow[];
  }>;

  fetchMetadataRowPosition(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    rowId: number,
    opts?: {
      sortBy?: string;
      asc?: boolean;
      signal?: AbortSignal;
    }
  ): Promise<{
    rowId: number;
    index: number;
  }>;

  fetchMetadataImageCellObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    rowIndex: number,
    columnName: string,
    opts?: {
      rowId?: number | string;
      sortBy?: string;
      asc?: boolean;
      size?: number;
      applyTransform?: boolean;
      inline?: boolean;
      format?: string;
      contrastMode?: MetadataContrastMode;
      /** What the caller knows of the image file: another version is another image (rewritten in place). */
      version?: string;
      signal?: AbortSignal;
    }
  ): Promise<{ url: string; revoke: () => void }>;

  /** Render several metadata image cells in one request, for populating a freshly-scrolled screenful of gallery thumbnails. */
  fetchMetadataImageCellsBatch(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    opts: {
      items: Array<{ rowId?: number | string; rowIndex?: number; columnName: string }>;
      size?: number;
      applyTransform?: boolean;
      inline?: boolean;
      format?: string;
      contrastMode?: MetadataContrastMode;
      sortBy?: string;
      asc?: boolean;
      signal?: AbortSignal;
    }
  ): Promise<{
    tableName: string;
    fmt: string;
    items: Array<{
      rowId: number | string | null;
      rowIndex: number | null;
      columnName: string;
      contentType?: string | null;
      dataUrl: string;
    }>;
    errors: Array<{ rowId: number | string | null; rowIndex: number | null; columnName: string; error: string }>;
  }>;

  getMetadataImageCellUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    rowIndex: number,
    columnName: string,
    opts?: {
      rowId?: number | string;
      sortBy?: string;
      asc?: boolean;
      size?: number;
      applyTransform?: boolean;
      inline?: boolean;
      format?: string;
      contrastMode?: MetadataContrastMode;
    }
  ): string;

  runMetadataTableAction(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    payload: MetadataTableActionPayload,
  ): Promise<MetadataTableActionResult>;

  /** The row ids of a selection by index (Select all, ranges), resolved by the API in one request; null when
   * the API cannot (the viewer then reads the table itself). */
  resolveMetadataSelectionIds?(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tableName: string,
    selection: {
      baseMode: "none" | "all";
      ranges: Array<{ start: number; end: number }>;
      sortBy?: string | null;
      asc?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<{ ids: number[]; count: number; totalRows: number } | null>;


  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (Tilt series)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * List tilt series for a SetOfTiltSeries output.
   */
  listOutputTiltSeries(
    projectId: Id,
    protocolId: Id,
    outputName: string,
  ): Promise<any[]>;

  // Tilt series: fetch all views/frames for one tilt series
  fetchTiltSeriesFrames(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tiltSeriesId: Id,
  ): Promise<any>;

  // Tilt series: fetch image object URL for a single view
  fetchTiltSeriesViewImageObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tiltSeriesId: Id,
    viewIndex: number,
    opts?: FetchImageSliceOptions,
  ): Promise<ObjectUrlResult>;

  fetchTiltSeriesViewImagesBatch(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tiltSeriesId: Id,
    opts: TiltSeriesBatchPreviewOptions,
  ): Promise<TiltSeriesBatchPreviewResult>;

  // Tilt series: tilt images reduced for the viewer, many at once
  fetchTiltSeriesStack(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    tiltSeriesId: Id,
    opts?: TiltSeriesStackOptions,
  ): Promise<TiltSeriesStack>;

  // Tilt series: create a new SetOfTiltSeries based on current exclusions
  createNewSetOfTiltSeries(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    exclusions: TiltExclusionsPayload,
    restack: boolean,
  ): Promise<void>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (SetOfCTF)
  // ─────────────────────────────────────────────────────────────────────────────

  listOutputCTFs(
    projectId: Id,
    protocolId: Id,
    outputName: string,
  ): Promise<CtfModelListResult>;

  fetchCTFPsdImageObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    ctfId: Id,
    opts?: CtfImagePreviewOptions,
  ): Promise<ObjectUrlResult>;

  fetchCTFMicrographImageObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    ctfId: Id,
    opts?: CtfImagePreviewOptions,
  ): Promise<ObjectUrlResult>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (CTF tomography / CTF tilt series)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * List CTF tomo series for a SetOfCTFTomoSeries output.
   * The concrete payload shape is left to the backend; viewers will normalize it.
   */
  listOutputCTFTomoSeries(
    projectId: Id,
    protocolId: Id,
    outputName: string,
  ): Promise<any[]>;

  /**
   * Fetch all CTF estimation views for a single CTF tomo series.
   * This should return one entry per tilt with defocus, resolution, etc.
   */
  fetchCTFTomoSeriesViews(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    ctfSeriesId: Id,
  ): Promise<any>;

  /**
   * Create a new SetOfCTFTomoSeries based on the current exclusions.
   * The payload uses the same exclusion structure as SetOfTiltSeries.
   */
  createNewSetOfCTFTomoSeries(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    exclusions: CTFTomoExclusionsPayload,
  ): Promise<void>;

  fetchCTFPsdImage(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    psdPath: string,
    opts?: AuthenticatedRequestOptions,
  ): Promise<Blob>;


  // ─────────────────────────────────────────────────────────────────────────────
  // Analyze Results (External viewers for custom outputs)
  // ─────────────────────────────────────────────────────────────────────────────
  listExternalViewers(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    opts?: ExternalViewerListOptions,
  ): Promise<ExternalViewerDescriptor[]>;

  launchExternalViewer(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    viewerId: string,
    payload?: ExternalViewerLaunchPayload,
  ): Promise<ExternalViewerLaunchResult>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Project sharing / collaboration
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * List users that can be used as targets for project sharing.
   * The concrete payload shape is left to the backend; callers can normalize it.
   */
  listUsers(): Promise<ShareableUser[] | any>;

  /**
   * Share a project with one or more users.
   * Backend decides whether this overwrites or appends to existing shares.
   */
  shareProject(
    projectId: Id,
    userIds: Id[],
    options?: { groupIds?: Id[]; permission?: "view" | "work" | "manage" },
  ): Promise<void | { success: boolean }>;

  listProjectShares(
    projectId: Id,
  ): Promise<ShareableUser[] | any>;

  revokeProjectShare(
    projectId: Id,
    userId: Id,
  ): Promise<void | { success: boolean }>;

  revokeProjectGroupShare?(
    projectId: Id,
    groupId: Id,
  ): Promise<void>;


  // ─────────────────────────────────────────────────────────────────────────────
  // Settings (user + instance + host)
  // ─────────────────────────────────────────────────────────────────────────────

  fetchUserSettings(): Promise<UserSettings>;
  putUserSettings(payload: UserSettings): Promise<UserSettings>;
  patchUserSettings(patch: UserSettingsPatch): Promise<UserSettings>;

  fetchInstanceSettings(): Promise<InstanceSettings>;
  fetchInstanceResources(): Promise<InstanceResources>;
  putInstanceSettings(payload: InstanceSettings): Promise<InstanceSettings>;
  patchInstanceSettings(patch: InstanceSettingsPatch): Promise<InstanceSettings>;

  fetchJobsOverview(recentLimit?: number): Promise<JobMonitoringOverview>;
  fetchJobNodeCapabilities(timeoutSeconds?: number): Promise<NodeCapabilitiesList>;

  fetchEnvironmentVariables: () => Promise<EnvironmentVariable[]>;
  patchEnvironmentVariables: (patch: EnvironmentVariablesPatch) => Promise<EnvironmentVariable[]>;
  resetEnvironmentVariable: (variableName: string) => Promise<EnvironmentVariable[]>;

  fetchHostSettings(): Promise<HostSettings>;
  putHostSettings(payload: HostSettings): Promise<HostSettings | null>;
  patchHostSettings(patch: HostSettingsPatch): Promise<HostSettings | null>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Optional runtime capabilities
  // ─────────────────────────────────────────────────────────────────────────────

  getCapabilities?: () => ProjectServiceCapabilities;

  fetchProjectEffectiveSettings?: (
    projectId: Id,
  ) => Promise<ProjectEffectiveSettings>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Protocol logs (dynamic channels)
  // ─────────────────────────────────────────────────────────────────────────────

  fetchProtocolLogChannels(
    projectId: Id,
    protocolId: Id,
  ): Promise<ProtocolLogChannelsResponse>;

  fetchProtocolLogSearch(
    projectId: Id, protocolId: Id, channel: string, query: string,
    opts?: ProtocolLogSearchOptions,
  ): Promise<ProtocolLogSearchResponse>;

  fetchProtocolLogRaw?(
    projectId: Id,
    protocolId: Id,
    channel: string,
  ): Promise<Blob>;

  fetchProtocolLogWindow(
    projectId: Id,
    protocolId: Id,
    channel: string,
    opts?: ProtocolLogWindowOptions,
  ): Promise<ProtocolLogWindowResponse>;

  fetchProtocolLogsChunk(
    projectId: Id,
    protocolId: Id,
    offsets: ProtocolLogOffsets,
    opts?: {
      limit?: number;
      signal?: AbortSignal;
    },
  ): Promise<ProtocolLogsChunkResponse>;


  // ─────────────────────────────────────────────────────────────────────────────
  // Protocol tags
  // ─────────────────────────────────────────────────────────────────────────────

  listProjectTags(projectId: Id): Promise<ProtocolTag[]>;
  createProjectTag(projectId: Id, payload: ProtocolTagCreatePayload): Promise<ProtocolTag>;
  updateProjectTag(projectId: Id, tagId: string, payload: ProtocolTagUpdatePayload): Promise<ProtocolTag>;
  deleteProjectTag(projectId: Id, tagId: string): Promise<{ success: boolean }>;

  listProtocolTagIds(projectId: Id, protocolId: Id): Promise<string[]>;
  setProtocolTagIds(projectId: Id, protocolId: Id, tagIds: string[]): Promise<ProtocolTagIdsResult>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Context menu visibility policy
  // ─────────────────────────────────────────────────────────────────────────────
  getContextMenuVisibilityPolicy(
    projectId: Id,
  ): Promise<ContextMenuVisibilityPolicy>;


  // ─────────────────────────────────────────────────────────────────────────────
  // RelationParam support
  // ─────────────────────────────────────────────────────────────────────────────

  resolveProtocolRelationCandidates: (
    projectId: string | number,
    payload: ProtocolRelationCandidatesPayload,
  ) => Promise<ProtocolRelationCandidatesResult>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Wizards support
  // ─────────────────────────────────────────────────────────────────────────────  

  /** Runs the wizard the desktop form opens for a param; its dialogs come back to answer. */
  runProtocolWizard?: (
    projectId: string | number,
    payload: RunProtocolWizardPayload
  ) => Promise<unknown>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Protocol export (for sharing or external analysis)
  // ─────────────────────────────────────────────────────────────────────────────
  exportProtocols(
    projectId: Id,
    payload: ExportProtocolsRequestPayload,
  ): Promise<ExportProtocolsResult>;

  exportWorkflowProtocols(
    projectId: Id,
    payload: WorkflowExportRequestPayload,
  ): Promise<WorkflowExportResult>;

  importWorkflowProtocols(
    projectId: Id,
    payload: WorkflowImportRequestPayload,
  ): Promise<WorkflowImportResult>;

  writeRemoteFile(
    projectId: Id,
    protocolId: Id,
    payload: WriteRemoteFilePayload,
  ): Promise<WriteRemoteFileResult>;

  //-────────────────────────────────────────────────────────────────────────────
  // 2D Coordinates picking (for CTF, particle picking, etc.)
  //-────────────────────────────────────────────────────────────────────────────
  listCoords2dMicrographs(
    projectId: Id,
    protocolId: Id,
    outputName: string,
  ): Promise<Coords2dMicrographsResult>;

  fetchCoords2dForMicrograph(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    micId: Id,
  ): Promise<Coords2dPoint[]>;

  fetchCoords2dMicrographImageObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    micId: Id,
    opts?: {
      size?: number;
      format?: "png" | "webp" | "jpeg";
      signal?: AbortSignal;
    },
  ): Promise<ObjectUrlResult>;

  fetchCoords2dMicrographThumbnailObjectUrl(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    micId: Id,
    opts?: {
      size?: number;
      format?: "png" | "webp" | "jpeg";
      signal?: AbortSignal;
    },
  ): Promise<ObjectUrlResult>;

  createCoords2dOutputFromCurrentCoordinates(
    projectId: Id,
    protocolId: Id,
    outputName: string,
    payload: CreateCoords2dOutputPayload,
  ): Promise<CreateCoords2dOutputResult>;

  /* Xmipp particle picking session of a picking protocol. */
  fetchPickingSession?(projectId: Id, protocolId: Id): Promise<PickingSession>;
  fetchPickingParticles?(projectId: Id, protocolId: Id, micId: Id): Promise<PickingParticles>;
  savePickingParticles?(projectId: Id, protocolId: Id, micId: Id,
    coordinates: Array<{ id?: string; x: number; y: number }>, threshold?: number): Promise<void>;
  savePickingSettings?(projectId: Id, protocolId: Id, settings: number | PickingSettings): Promise<void>;
  pickPickingParticle?(projectId: Id, protocolId: Id, micId: Id, x: number, y: number,
    center: boolean): Promise<PickingPickResult>;
  pickingParticleMoved?(projectId: Id, protocolId: Id, micId: Id, x: number, y: number): Promise<void>;
  fetchPickingTemplatesObjectUrl?(projectId: Id, protocolId: Id,
    opts?: { size?: number; signal?: AbortSignal }): Promise<(ObjectUrlResult & { count: number }) | null>;
  fetchPickingMicrographImageObjectUrl?(projectId: Id, protocolId: Id, micId: Id,
    opts?: { size?: number; format?: "png" | "webp" | "jpeg"; signal?: AbortSignal }): Promise<ObjectUrlResult>;
  createPickingCoordinates?(projectId: Id, protocolId: Id): Promise<CreateCoords2dOutputResult>;
  fetchOpenPickingSessions?(projectId: Id): Promise<OpenPickingSession[]>;
  trainPickingClassifier?(projectId: Id, protocolId: Id, micId: Id): Promise<void>;
  correctPickingAndAutopickNext?(projectId: Id, protocolId: Id, micId: Id, nextMicId: Id | null): Promise<void>;
  closePickingSession?(projectId: Id, protocolId: Id): Promise<void>;

}
