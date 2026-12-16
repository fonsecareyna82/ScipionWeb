// src/api/projects.ts
import { ProtocolNode } from "./protocols";
import type {
  ProtocolViewerActionResponse,
  ProtocolViewerActionValues,
  ProtocolViewerTarget,
  ProtocolViewerCandidatesResponse,
  ProtocolViewerRuntimePreview,
  ProtocolFailure,
  ProtocolSummary,
} from "@/services/ProjectService";
import { BASE_URL } from "@/config";
import { Project } from "@/types/project";
import { fetchWithAuth } from "./auth";
import { normalizeTagIds } from "@/utils/protocol_tags";
import {
  PointerSelectableSetItemsOptions,
  PointerSelectableSetItemsPage,
  CTFTomoExclusionsPayload,
  FetchImageSliceOptions,
  ObjectUrlResult,
  TiltSeriesBatchPreviewResult,
  TiltSeriesBatchPreviewOptions,
  TiltSeriesStack,
  TiltSeriesStackOptions,
  TiltStackFrame,
  ProjectThumbnailList,
  ProjectThumbnailListOptions,
  TomogramVolumeStack,
  WorkflowDescriptor,
  TiltExclusionsPayload,
  SettingsObject,
  ProtocolLogChannelsResponse,
  ProtocolLogsChunkResponse,
  ProtocolLogOffsets,
  ProtocolTag,
  ProtocolTagCreatePayload,
  ProtocolTagUpdatePayload,
  ProtocolTagIdsResult,
  NextProtocolSuggestion,
  CreateCoords3dOutputFromPointsResult,
  CreateCoords3dOutputFromPointsOptions,
  ProjectThumbnailGroup,
  ProjectThumbnailItemsOptions,
  ProjectThumbnailObjectUrlOptions,
  FscPoint,
  ImportProjectPayload,
  ProjectEffectiveSettings,
  SystemVersionInfo,
  SystemUpdateCheck,
  RunProtocolWizardPayload,
  MetadataContrastMode,
  RunProtocolViewerWizardPayload,
  ExportProtocolsRequestPayload,
  ExportProtocolsResult,
  WorkflowExportRequestPayload,
  WorkflowExportResult,
  WorkflowImportRequestPayload,
  WorkflowImportResult,
  WriteRemoteFilePayload,
  WriteRemoteFileResult,
  Coords2dMicrographsResult,
  Coords2dPoint,
  CreateCoords2dOutputPayload,
  CreateCoords2dOutputResult,
  OpenPickingSession,
  PickingParticles,
  PickingPickResult,
  ProjectRevision,
  ProjectOverview,
  ProjectResult,
  ProjectImportProgress,
  StreamingMonitor,
  StreamingMonitorAcquisition,
  StreamingMonitorFlow,
  TomoMonitorQuery,
  StreamingMonitorQuery,
  TomoMonitor,
  TomoMonitorTilt,
  ObjectUrlResult as MonitorObjectUrlResult,
  StreamingMonitorThresholds,
  MonitorWorkflowFilter,
  ProtocolLaunch,
  ProjectDiskUsage,
  BrowseOptions,
  ProtocolActivity,
  PickingSettings,
  PickingSession,
  RenameProtocolPayload,
  ExternalViewerDescriptor,
  ExternalViewerListOptions,
  ExternalViewerLaunchPayload,
  ExternalViewerLaunchResult,
  ProtocolOutputThumbnailItem,
  ProtocolOutputThumbnailsOptions,
  ProtocolOutputThumbnailsResponse,
  AuthenticatedRequestOptions,
  IntegratedAnalyzeContext,
  TomogramReview,
  TomogramReviewContext,
  TomogramReviewPatch,
  TomogramReviewSchema,
  TomogramReviewSchemaPut,
  TomogramReviewSubsetRequest,
  TomogramReviewSubsetResult,
  ProtocolStep,
  ProtocolStepStatus,
  ProtocolWorkflowExecutionPreflight,
  ProtocolWorkflowExecutionMode,
  ProtocolWorkflowExecutionScope,
  ProtocolRuntimeSummary,
  VolumeData3d,
  ProjectFetchOptions,
  CtfImagePreviewOptions,
  CtfModelListResult,
  Coordinates3dGalleryRequest,
  Coordinates3dGalleryResult,
  WorkflowFileInspection,
  WorkflowFileImportResult,
  ProtocolRelationCandidatesPayload,
  ProtocolRelationCandidatesResult,
} from "@/services/ProjectService";

const ACTION_LAUNCH = "launch";
const ACTION_SAVE = "save";
const ACTION_RENAME = "rename";
const ACTION_RESTART_ALL = "restart-all";
const ACTION_CONTINUE_ALL = "continue-all";
const ACTION_RESET_FROM = "reset-from";
const ACTION_STOP = "stop";
const ACTION_WORKFLOW_EXECUTION = "workflow-execution";


type Id = string | number | null | undefined;


class ApiError extends Error {
  status?: number;
  detail?: unknown;
  data?: unknown;
  constructor(
    message: string,
    opts?: { status?: number; detail?: unknown; data?: unknown },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = opts?.status;
    this.detail = opts?.detail;
    this.data = opts?.data;
  }
}

async function safeJson<T = any>(response: Response): Promise<T> {
  const text = await response.text();
  if (!text) return undefined as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

async function toApiError(response: Response, fallback: string): Promise<ApiError> {
  // toApiError
  let payload: any;
  try {
    payload = await safeJson<any>(response);
  } catch {
    payload = undefined;
  }

  const normalizeStringList = (value: any): string[] => {
    // normalizeStringList
    if (value == null) return [];
    if (Array.isArray(value)) {
      return value
        .map((v) => String(v))
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    if (typeof value === "string") {
      const s = value.trim();
      return s ? [s] : [];
    }
    const s = String(value).trim();
    return s ? [s] : [];
  };

  const extractBackendErrors = (data: any): string[] => {
    // extractBackendErrors
    if (!data) return [];

    // New backend contract: { status: number, errors: string[], workflow: [] }
    if (typeof data === "object" && data !== null) {
      const errors = normalizeStringList((data as any).errors);
      if (errors.length > 0) return errors;

      // Backward compatibility: FastAPI HTTPException detail/message/error
      const legacyDetail = (data as any).detail ?? (data as any).message ?? (data as any).error ?? null;
      const legacyErrors = normalizeStringList(legacyDetail);
      if (legacyErrors.length > 0) return legacyErrors;
    }

    // If server returns plain text or something unexpected
    if (typeof data === "string") return normalizeStringList(data);

    return [];
  };

  const errors = extractBackendErrors(payload);

  const message =
    (errors.length > 0 && errors.join("\n")) ||
    (typeof payload === "object" && payload !== null && typeof (payload as any).message === "string" && (payload as any).message) ||
    (typeof payload === "object" && payload !== null && typeof (payload as any).detail === "string" && (payload as any).detail) ||
    (typeof payload === "string" && payload.trim() ? payload.trim() : "") ||
    fallback;

  // Prefer returning string[] in detail for consistent UI consumption
  const detail =
    errors.length > 0
      ? errors
      : typeof payload === "object" && payload !== null
        ? (payload as any).detail
        : undefined;

  return new ApiError(message || fallback, {
    status: response.status,
    detail,
    data: payload,
  });
}


function normalizeProjectThumbnailItems(raw: any): ProjectThumbnailGroup[] {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];

  return list
    .map((group: any) => {
      const protocolId = group?.protocolId ?? group?.protocol_id ?? group?.id ?? null;
      if (protocolId === null || protocolId === undefined) return null;

      const outputs = Array.isArray(group?.outputs)
        ? group.outputs
          .map((output: any) => ({
            outputName: output?.outputName ?? output?.output_name ?? null,
            outputClassName: output?.outputClassName ?? output?.output_class_name ?? null,
            exists: output?.exists !== undefined ? Boolean(output.exists) : true,
            thumbnailUrl: output?.thumbnailUrl ?? output?.thumbnail_url ?? null,
            thumbnailDataUrl: output?.thumbnailDataUrl ?? output?.thumbnail_data_url ?? null,
            thumbnailRebuildUrl:
              output?.thumbnailRebuildUrl ?? output?.thumbnail_rebuild_url ?? null,
          }))
          .filter(Boolean)
        : [];

      return {
        protocolId,
        label:
          group?.protocolLabel ??
          group?.protocol_label ??
          group?.label ??
          group?.name ??
          `Protocol ${String(protocolId)}`,
        status: group?.status ?? undefined,
        outputs,
      } satisfies ProjectThumbnailGroup;
    })
    .filter(Boolean) as ProjectThumbnailGroup[];
}

async function resolveProjectThumbnailBaseUrl(
  projectId: Id,
  sourceUrl: string | null | undefined,
  field: "thumbnailUrl" | "thumbnailItemsUrl",
): Promise<string | null> {
  const direct = resolveBackendUrl(sourceUrl);
  if (direct) return direct;

  const project = await fetchProject(projectId);
  return resolveBackendUrl((project as any)?.[field] ?? null);
}

function normalizeOptionalString(value: any): string | null {
  // normalizeOptionalString
  const text = String(value ?? "").trim();
  if (!text || text === "unknown" || text === "null" || text === "undefined") {
    return null;
  }
  return text;
}

function normalizeSystemVersionInfo(raw: any): SystemVersionInfo {
  // normalizeSystemVersionInfo
  const obj = raw && typeof raw === "object" ? raw : {};

  return {
    apiVersion: normalizeOptionalString(obj.apiVersion),
    webVersion: normalizeOptionalString(obj.webVersion),
    currentVersion: normalizeOptionalString(obj.currentVersion),
    lastUpdateVersion: normalizeOptionalString(obj.lastUpdateVersion),
    lastUpdateAt: normalizeOptionalString(obj.lastUpdateAt),
    updateBaseUrl: normalizeOptionalString(obj.updateBaseUrl),
    serveWeb: typeof obj.serveWeb === "boolean" ? obj.serveWeb : Boolean(obj.serveWeb),
    webDistPath: normalizeOptionalString(obj.webDistPath),
  };
}

function normalizeSystemUpdateCheck(raw: any): SystemUpdateCheck {
  // normalizeSystemUpdateCheck
  const obj = raw && typeof raw === "object" ? raw : {};
  const versionInfo = normalizeSystemVersionInfo(obj);

  return {
    ...versionInfo,
    checkOk: obj.checkOk !== false,
    error: normalizeOptionalString(obj.error),
    manifestUrl: normalizeOptionalString(obj.manifestUrl),
    latestVersion: normalizeOptionalString(obj.latestVersion),
    updateAvailable: obj.updateAvailable === true,
    apiArchive: normalizeOptionalString(obj.apiArchive),
    webArchive: normalizeOptionalString(obj.webArchive),
    apiArchiveUrl: normalizeOptionalString(obj.apiArchiveUrl),
    webArchiveUrl: normalizeOptionalString(obj.webArchiveUrl),
    updateCommand: normalizeOptionalString(obj.updateCommand),
  };
}

/* ======================= SYSTEM ======================= */

export async function fetchSystemVersion(): Promise<SystemVersionInfo> {
  // fetchSystemVersion
  const response = await fetchWithAuth(`${BASE_URL}/system/version`, {
    method: "GET",
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch system version");
  }

  const raw = await safeJson<any>(response);
  return normalizeSystemVersionInfo(raw);
}

export async function fetchSystemUpdateCheck(): Promise<SystemUpdateCheck> {
  // fetchSystemUpdateCheck
  const response = await fetchWithAuth(`${BASE_URL}/system/update-check`, {
    method: "GET",
    cache: "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to check for updates");
  }

  const raw = await safeJson<any>(response);
  return normalizeSystemUpdateCheck(raw);
}

/* ======================= PROJECTS ======================= */
export async function fetchProjects(): Promise<Project[]> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/`);
  if (!response.ok) throw await toApiError(response, "Failed to fetch projects");
  return safeJson<Project[]>(response);
}

export async function fetchProject(projectId: Id, opts: ProjectFetchOptions = {}): Promise<Project> {
  const params = new URLSearchParams();

  if (opts.includeTableMetrics === true) params.set("includeTableMetrics", "true");

  const query = params.toString();
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}${query ? `?${query}` : ""}`);

  if (!response.ok) throw await toApiError(response, "Failed to fetch project");

  return safeJson<Project>(response);
}

export async function fetchProjectEffectiveSettings(
  projectId: Id,
): Promise<ProjectEffectiveSettings> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/effective-settings`,
    { method: "GET" },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch project effective settings");
  }

  const data = await safeJson<ProjectEffectiveSettings>(response);

  const raw = (data && typeof data === "object") ? data : ({} as ProjectEffectiveSettings);
  const settings =
    raw && typeof raw.settings === "object" && raw.settings !== null
      ? raw.settings
      : {};

  return {
    projectId: raw?.projectId ?? projectId,
    settings: {
      user:
        settings.user && typeof settings.user === "object"
          ? settings.user
          : null,
      instance:
        settings.instance && typeof settings.instance === "object"
          ? settings.instance
          : null,
      host:
        settings.host && typeof settings.host === "object"
          ? settings.host
          : null,
    },
  };
}

export async function fetchProjectThumbnailItems(
  projectId: Id,
  opts: ProjectThumbnailItemsOptions = {},
): Promise<ProjectThumbnailGroup[]> {
  const {
    sourceUrl,
    size = 320,
    maxProtocols = 12,
    maxOutputsPerProtocol = 4,
    inlineImages = false,
    signal,
    cache,
  } = opts;

  const baseUrl = await resolveProjectThumbnailBaseUrl(
    projectId,
    sourceUrl,
    "thumbnailItemsUrl",
  );

  if (!baseUrl) {
    return [];
  }

  const parsed = new URL(baseUrl, window.location.origin);
  parsed.searchParams.set("size", String(size));
  parsed.searchParams.set("maxProtocols", String(maxProtocols));
  parsed.searchParams.set("maxOutputsPerProtocol", String(maxOutputsPerProtocol));

  if (inlineImages) {
    parsed.searchParams.set("inlineImages", "true");
  }

  const payload = await fetchJsonUrl(parsed.toString(), {
    signal,
    cache: cache ?? "default",
  });

  return normalizeProjectThumbnailItems(payload);
}

export async function fetchProjectThumbnailObjectUrl(
  projectId: Id,
  opts: ProjectThumbnailObjectUrlOptions = {},
): Promise<string> {
  const {
    sourceUrl,
    size = 960,
    signal,
    cache,
  } = opts;

  const baseUrl = await resolveProjectThumbnailBaseUrl(
    projectId,
    sourceUrl,
    "thumbnailUrl",
  );

  if (!baseUrl) {
    throw new Error("Project thumbnail is not available");
  }

  const parsed = new URL(baseUrl, window.location.origin);
  parsed.searchParams.set("size", String(size));

  return fetchBlobObjectUrl(parsed.toString(), {
    signal,
    cache: cache ?? "default",
  });
}

function normalizeProtocolOutputThumbnailItem(raw: any): ProtocolOutputThumbnailItem | null {
  const protocolId = raw?.protocolId ?? raw?.protocol_id ?? null;
  const outputName = String(raw?.outputName ?? raw?.output_name ?? "").trim();

  if (protocolId == null || !outputName) return null;

  return {
    protocolId,
    outputName,
    outputClassName: raw?.outputClassName ?? raw?.output_class_name ?? null,
    exists: raw?.exists !== undefined ? Boolean(raw.exists) : false,
    cached: raw?.cached !== undefined ? Boolean(raw.cached) : false,
    thumbnailUrl: raw?.thumbnailUrl ?? raw?.thumbnail_url ?? null,
    thumbnailDataUrl: raw?.thumbnailDataUrl ?? raw?.thumbnail_data_url ?? null,
    error: raw?.error ?? null,
  };
}

function normalizeProtocolOutputThumbnailsResponse(
  raw: any,
  projectId: Id,
): ProtocolOutputThumbnailsResponse {
  const itemsRaw = Array.isArray(raw?.items) ? raw.items : [];
  const items = itemsRaw
    .map((item: any) => normalizeProtocolOutputThumbnailItem(item))
    .filter(Boolean) as ProtocolOutputThumbnailItem[];

  return {
    projectId: raw?.projectId ?? raw?.project_id ?? projectId,
    size: Number(raw?.size ?? 128),
    items,
  };
}

export async function fetchProtocolOutputThumbnails(
  projectId: Id,
  opts: ProtocolOutputThumbnailsOptions,
): Promise<ProtocolOutputThumbnailsResponse> {
  const {
    size = 128,
    inlineImages = true,
    outputs,
    signal,
    cache,
  } = opts;

  const cleanOutputs = (outputs ?? [])
    .map((item) => ({
      protocolId: Number(item.protocolId),
      outputName: String(item.outputName ?? "").trim(),
    }))
    .filter((item) => Number.isFinite(item.protocolId) && item.outputName.length > 0);

  if (!cleanOutputs.length) {
    return {
      projectId,
      size,
      items: [],
    };
  }

  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/output-thumbnails`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    cache: cache ?? "default",
    signal,
    body: JSON.stringify({
      size,
      inlineImages,
      outputs: cleanOutputs,
    }),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch protocol output thumbnails");
  }

  const payload = await safeJson<any>(response);
  return normalizeProtocolOutputThumbnailsResponse(payload, projectId);
}

export async function createProject(
  name: string,
  description: string,
): Promise<Project> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/`, {
    method: "POST",
    body: JSON.stringify({ name, description }),
  });
  if (!response.ok) throw await toApiError(response, "Failed to create project");
  return safeJson<Project>(response);
}

export async function importProject(
  payload: ImportProjectPayload,
): Promise<Project> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/import`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      projectLocation: payload.projectLocation,
      projectName: payload.projectName,
      ...(payload.importId ? { importId: payload.importId } : {}),
    }),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to import project");
  }

  return safeJson<Project>(response);
}

/** Ask an import of the user to stop: it undoes what it did (its copy removed in the background). */
export async function stopProjectImport(importId: string): Promise<void> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/import/${encodeURIComponent(importId)}/stop`, {
    method: "POST" });
  if (!response.ok) throw await toApiError(response, "The import could not be stopped");
}

/** How far an import of the user has gone; null until the server has started it. */
export async function fetchProjectImportProgress(importId: string): Promise<ProjectImportProgress | null> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/import/${encodeURIComponent(importId)}`, {
    method: "GET", cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw await toApiError(response, "Could not read how the import goes");
  return safeJson<ProjectImportProgress>(response);
}

/* ======================= PROTOCOL READS ======================= */

/** The runtime form of a protocol viewer; the server must enable viewers. */
export async function fetchProtocolViewerRuntimePreview(
  projectId: Id,
  protocolId: Id,
  viewerId: string,
  opts: {signal?: AbortSignal; target?: ProtocolViewerTarget} = {},
): Promise<ProtocolViewerRuntimePreview> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/viewers/runtime-preview`,
    {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      cache: "no-store",
      signal: opts.signal,
      body: JSON.stringify(opts.target ? {viewerId, target: opts.target} : {viewerId}),
    },
  );
  if (!response.ok) throw await toApiError(response, "Dynamic protocol viewer preview is unavailable");
  return safeJson<ProtocolViewerRuntimePreview>(response);
}

/** Run one viewer action; the server describes the Views it produced. */
export async function runProtocolViewerAction(
  projectId: Id,
  protocolId: Id,
  viewerId: string,
  action: string,
  values: ProtocolViewerActionValues,
  opts: {signal?: AbortSignal; target?: ProtocolViewerTarget; inBrowser?: boolean} = {},
): Promise<ProtocolViewerActionResponse> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/viewers/action`,
    {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      cache: "no-store",
      signal: opts.signal,
      body: JSON.stringify({
        viewerId, action, values,
        ...(opts.target ? {target: opts.target} : {}),
        ...(opts.inBrowser ? {inBrowser: true} : {}),
      }),
    },
  );
  if (!response.ok) {
    // The server answers {detail: {code, messages}} for expected failures.
    let payload: any;
    try { payload = await safeJson<any>(response); } catch { payload = undefined; }
    const detail = payload && typeof payload === "object" ? payload.detail : undefined;
    const code = typeof detail?.code === "string" ? detail.code
      : typeof detail === "string" ? detail : `http_${response.status}`;
    const messages = Array.isArray(detail?.messages)
      ? detail.messages.filter((m: unknown): m is string => typeof m === "string").slice(0, 32)
      : [];
    throw new ProtocolViewerActionError(code, messages, response.status);
  }
  return safeJson<ProtocolViewerActionResponse>(response);
}

export class ProtocolViewerActionError extends Error {
  constructor(
    public readonly code: string,
    public readonly messages: string[],
    public readonly status: number,
  ) {
    super(messages[0] || code);
    this.name = "ProtocolViewerActionError";
  }
}

/** Read-only viewer candidates for a persisted protocol (no viewer execution). */
export async function fetchProtocolViewerCandidates(
  projectId: Id,
  protocolId: Id,
): Promise<ProtocolViewerCandidatesResponse> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/viewers`,
    { method: "GET", cache: "no-store" },
  );
  if (!response.ok) throw await toApiError(response, "Failed to fetch protocol viewers");
  return safeJson<ProtocolViewerCandidatesResponse>(response);
}


export async function fetchProtocolDetails(
  projectId: Id,
  protocolId: Id,
): Promise<ProtocolNode> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}`,
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to fetch protocol details");
  return safeJson<ProtocolNode>(response);
}

export async function fetchProtocolRuntimeSummaries(
  projectId: Id,
  protocolIds: Id[],
): Promise<ProtocolRuntimeSummary[]> {
  const normalizedIds =
    Array.from(
      new Set(
        (protocolIds ?? [])
          .map(
            (protocolId) =>
              String(
                protocolId ?? ""
              ).trim()
          )
          .filter(Boolean)
      )
    );

  if (!normalizedIds.length) {
    return [];
  }

  const query =
    new URLSearchParams();

  normalizedIds.forEach(
    (protocolId) => {
      query.append(
        "protocolIds",
        protocolId,
      );
    }
  );

  const response =
    await fetchWithAuth(
      `${BASE_URL}/projects/${projectId}/runtime/protocols?${query.toString()}`,
      {
        method: "GET",
        cache: "no-store",
      },
    );

  if (!response.ok) {
    throw await toApiError(
      response,
      "Failed to fetch protocol runtime",
    );
  }

  const payload =
    await safeJson<
      ProtocolRuntimeSummary[]
    >(
      response
    );

  return Array.isArray(payload)
    ? payload
    : [];
}

export async function fetchNewProtocolDetails(
  projectId: Id,
  protocolClass: string,
): Promise<ProtocolNode> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protclass/${protocolClass}`,
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to fetch protocol details");
  return safeJson<ProtocolNode>(response);
}

/* ======================= EXEC/SAVE ======================= */
export async function executeProtocol(
  projectId: Id,
  protocolId: Id,
  protocolClassName: string,
  params: Record<string, any>,
  mode?: string,
): Promise<any> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/${ACTION_LAUNCH}`, {
    method: "POST",
    body: JSON.stringify({ protocolId, protocolClassName, params, mode }),
  });
  if (!response.ok) throw await toApiError(response, "Failed to execute protocol");
  return safeJson<any>(response);
}

export async function saveProtocol(
  projectId: Id,
  protocolId: Id,
  protocolClassName: string,
  params: Record<string, any>,
): Promise<any> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/${ACTION_SAVE}`, {
    method: "POST",
    body: JSON.stringify({ protocolId, protocolClassName, params }),
  });
  if (!response.ok) throw await toApiError(response, "Failed to save protocol");
  return safeJson<any>(response);
}

/* ======================= PROJECT MUTATIONS ======================= */
export async function renameProject(
  id: Id,
  newName: string,
  newDescription: string,
): Promise<any> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: newName, description: newDescription }),
  });
  console.log(response);
  if (!response.ok) throw await toApiError(response, "Failed to rename project");
  return safeJson<any>(response);
}

export async function deleteProject(id: Id): Promise<void> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${id}`, {
    method: "DELETE",
  });
  if (!response.ok) throw await toApiError(response, "Failed to delete project");
}

/* ======================= TAGS ======================= */

function normalizeProtocolTag(raw: any): ProtocolTag | null {
  // normalizeProtocolTag
  if (!raw || typeof raw !== "object") return null;

  const id = String(raw.id ?? "").trim();
  const title = String(raw.title ?? "").trim();

  if (!id || !title) return null;

  return {
    id,
    projectId: raw.projectId ?? raw["projectId"],
    title,
    description: raw.description ?? null,
    color: raw.color ?? null,
    createdAt: raw.createdAt ?? raw["createdAt"],
    updatedAt: raw.updatedAt ?? raw["updatedAt"],
  };
}

function normalizeProjectTagsResponse(raw: any): ProtocolTag[] {
  // normalizeProjectTagsResponse
  const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.tags) ? raw.tags : [];
  return arr.map(normalizeProtocolTag).filter(Boolean) as ProtocolTag[];
}

function normalizeProtocolTagIdsResult(raw: any): ProtocolTagIdsResult {
  // normalizeProtocolTagIdsResult
  if (Array.isArray(raw)) return { tagIds: normalizeTagIds(raw), ignoredTagIds: [] };

  return {
    protocolId: raw?.protocolId != null ? String(raw.protocolId) : undefined,
    tagIds: normalizeTagIds(raw?.tagIds ?? raw?.tags),
    ignoredTagIds: normalizeTagIds(raw?.ignoredTagIds),
  };
}

export async function listProjectTags(projectId: Id): Promise<ProtocolTag[]> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/tags`, { method: "GET" });
  if (!res.ok) throw await toApiError(res, "Failed to fetch project tags");

  const raw = await safeJson<any>(res);
  return normalizeProjectTagsResponse(raw);
}

export async function createProjectTag(
  projectId: Id,
  payload: ProtocolTagCreatePayload,
): Promise<ProtocolTag> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/tags`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  if (!res.ok) throw await toApiError(res, "Failed to create tag");

  const raw = await safeJson<any>(res);
  const tag = normalizeProtocolTag(raw);
  if (!tag) throw new Error("Invalid tag response");
  return tag;
}

export async function updateProjectTag(
  projectId: Id,
  tagId: string,
  payload: ProtocolTagUpdatePayload,
): Promise<ProtocolTag> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/tags/${encodeURIComponent(tagId)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });
  if (!res.ok) throw await toApiError(res, "Failed to update tag");

  const raw = await safeJson<any>(res);
  const tag = normalizeProtocolTag(raw);
  if (!tag) throw new Error("Invalid tag response");
  return tag;
}

export async function deleteProjectTag(
  projectId: Id,
  tagId: string,
): Promise<{ success: boolean }> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/tags/${encodeURIComponent(tagId)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw await toApiError(res, "Failed to delete tag");

  const raw = await safeJson<any>(res);
  if (raw && typeof raw === "object" && typeof (raw as any).success === "boolean") {
    return { success: (raw as any).success };
  }
  return { success: true };
}

export async function listProtocolTagIds(
  projectId: Id,
  protocolId: Id,
): Promise<string[]> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/tags`,
    { method: "GET" },
  );
  if (!res.ok) throw await toApiError(res, "Failed to fetch protocol tags");

  const raw = await safeJson<any>(res);
  return normalizeProtocolTagIdsResult(raw).tagIds;
}

export async function setProtocolTagIds(
  projectId: Id,
  protocolId: Id,
  tagIds: string[],
): Promise<ProtocolTagIdsResult> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/tags`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tagIds: (tagIds ?? []).map((x) => String(x)) }),
    },
  );
  if (!res.ok) throw await toApiError(res, "Failed to set protocol tags");

  const raw = await safeJson<any>(res);
  return normalizeProtocolTagIdsResult(raw);
}


/* ======================= PROJECT SHARING ======================= */

/**
 * List users available for project sharing.
 * Backend endpoint: GET /users
 */
export async function listUsers(): Promise<any[]> {
  const response = await fetchWithAuth(`${BASE_URL}/users/`, {
    method: "GET",
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch users");
  }
  const data = await safeJson<any>(response);
  // If backend returns a non-array shape, normalize to empty array
  return Array.isArray(data) ? data : [];
}

/**
 * Share a project with one or more users.
 * Backend endpoint: POST /projects/{projectId}/share
 * Body: { userIds: [...] }
 */
export type ProjectAccessLevel = "view" | "work" | "manage";

export type ShareOptions = { groupIds?: (string | number)[]; permission?: ProjectAccessLevel };

export async function shareProject(
  projectId: Id,
  userIds: (string | number)[],
  options: ShareOptions = {},
): Promise<void | { success: boolean }> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/share`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userIds,
        groupIds: options.groupIds ?? [],
        permission: options.permission ?? "work",
      }),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to share project");
  }

  // Backend puede responder 204 vacío o un JSON con { success: true }
  const text = await response.text();
  if (!text) {
    return;
  }
  try {
    return JSON.parse(text) as { success: boolean };
  } catch {
    return;
  }
}

/**
 * Revoke project share for a specific user.
 * Backend endpoint: DELETE /projects/{projectId}/share/{userId}
 */
export async function revokeProjectShare(
  projectId: Id,
  userId: Id,
): Promise<void | { success: boolean }> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/share/${userId}`,
    {
      method: "DELETE",
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to revoke project share");
  }

  const text = await response.text();
  if (!text) {
    return;
  }
  try {
    return JSON.parse(text) as { success: boolean };
  } catch {
    return;
  }
}

/** Revoke the share of a project with a group. */
export async function revokeProjectGroupShare(projectId: Id, groupId: Id): Promise<void> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/share/group/${groupId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to revoke the group's access");
  }
}

export async function listProjectShares(projectId: Id): Promise<any[]> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/shares`,
    {
      method: "GET",
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch project shares");
  }

  const data = await safeJson<any>(response);

  if (Array.isArray(data)) {
    return data;
  }
  if (data && Array.isArray((data as any).shares)) {
    return (data as any).shares;
  }
  if (data && Array.isArray((data as any).results)) {
    return (data as any).results;
  }

  // Fallback if backend returns an unexpected structure
  return [];
}

/* ======================= SETTINGS ======================= */

/**
 * User settings (JSON object).
 * Backend endpoints:
 * - GET  /settings/user
 * - PUT  /settings/user
 */
export async function fetchUserSettings(): Promise<SettingsObject> {
  const response = await fetchWithAuth(`${BASE_URL}/settings/user`, {
    method: "GET",
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch user settings");
  }
  const data = await safeJson<SettingsObject>(response);
  return (data && typeof data === "object") ? data : {};
}

export async function updateUserSettings(
  settings: SettingsObject,
): Promise<SettingsObject> {
  const response = await fetchWithAuth(`${BASE_URL}/settings/user`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings ?? {}),
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to update user settings");
  }
  const data = await safeJson<SettingsObject>(response);
  return (data && typeof data === "object") ? data : {};
}

/**
 * Instance settings (admin-only JSON object).
 * Backend endpoints:
 * - GET  /settings/instance
 * - PUT  /settings/instance
 */
export async function fetchInstanceSettings(): Promise<SettingsObject> {
  const response = await fetchWithAuth(`${BASE_URL}/settings/instance`, {
    method: "GET",
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch instance settings");
  }
  const data = await safeJson<SettingsObject>(response);
  return (data && typeof data === "object") ? data : {};
}

export async function updateInstanceSettings(
  settings: SettingsObject,
): Promise<SettingsObject> {
  const response = await fetchWithAuth(`${BASE_URL}/settings/instance`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings ?? {}),
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to update instance settings");
  }
  const data = await safeJson<SettingsObject>(response);
  return (data && typeof data === "object") ? data : {};
}


/* ======================= LOAD PROTOCOLS ======================= */
export async function loadProtocols(projectId: number): Promise<any> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols`, { method: "GET" }
  );
  if (!response.ok) throw await toApiError(response, "Failed to fetch protocols");
  return safeJson<any>(response);
}

/*====================== PROTOCOL STEPS ========================== */
export async function fetchProtocolSteps(
  projectId: Id,
  protocolId: Id,
): Promise<ProtocolStep[]> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/steps`,
    { method: "GET", cache: "no-store" },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch protocol steps");
  }

  const raw = await safeJson<any>(response);
  return Array.isArray(raw) ? raw : [];
}

export async function updateProtocolStepStatus(
  projectId: Id,
  protocolId: Id,
  stepIndex: number,
  status: ProtocolStepStatus,
): Promise<ProtocolStep> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/steps/${stepIndex}/status`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to update protocol step status");
  }

  return safeJson<ProtocolStep>(response);
}

/* ======================= PROJECT WORKFLOWS ======================= */

/**
 * Fetch predefined workflows / pipelines for a given project.
 * Backend endpoint: GET /projects/workflows
 */
export async function fetchWorkflows(): Promise<WorkflowDescriptor[]> {
  const url = `${BASE_URL}/projects/workflows`;
  const response = await fetchWithAuth(url, { method: "GET" });

  if (!response.ok) {
    console.error("[fetchWorkflows] error response", response);
    throw await toApiError(response, "Failed to fetch project workflows");
  }
  const data = await safeJson<any>(response);
  if (Array.isArray(data)) return data as WorkflowDescriptor[];
  if (data && Array.isArray((data as any).workflows)) return (data as any).workflows as WorkflowDescriptor[];
  if (data && Array.isArray((data as any).results)) return (data as any).results as WorkflowDescriptor[];

  return [];
}

export async function inspectWorkflowFile(
  path: string,
): Promise<WorkflowFileInspection> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/workflows/inspect-file`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    },
  );

  if (!response.ok) {
    throw await toApiError(
      response,
      "Failed to inspect workflow file",
    );
  }

  return safeJson<WorkflowFileInspection>(response);
}


export async function importWorkflowFile(
  projectId: Id,
  path: string,
): Promise<WorkflowFileImportResult> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(
      String(projectId),
    )}/workflows/import-file`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    },
  );

  if (!response.ok) {
    throw await toApiError(
      response,
      "Failed to import workflow file",
    );
  }

  return safeJson<WorkflowFileImportResult>(response);
}


export interface loadWorkflowPayload {
  workflowId: string;
}

/**
 * Load a predefined workflow to an existing project.
 * Backend endpoint: POST /projects/{projectId}/workflows/load
 */
export async function loadWorkflow(
  projectId: string | number,
  payload: loadWorkflowPayload,
): Promise<any> {
  const url = `${BASE_URL}/projects/${encodeURIComponent(
    String(projectId),
  )}/workflows/load`;

  const response = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to apply workflow to project");
  }

  return safeJson<any>(response);
}


function normalizeExternalViewer(raw: any): ExternalViewerDescriptor | null {
  if (!raw || typeof raw !== "object") return null;

  const id = String(
    raw.id ??
    raw.viewerId ??
    raw.name ??
    raw.className ??
    raw.class_name ??
    "",
  ).trim();

  if (!id) return null;

  const label = String(
    raw.label ??
    raw.name ??
    raw.className ??
    raw.class_name ??
    id,
  ).trim();

  return {
    id,
    label,
    className: raw.className ?? raw.class_name ?? null,
    moduleName: raw.moduleName ?? raw.module_name ?? null,
    available: raw.available !== false,
    reason: raw.reason ?? raw.message ?? null,
    formViewerId: typeof raw.formViewerId === "string" && raw.formViewerId ? raw.formViewerId : null,
  };
}

function normalizeExternalViewerList(raw: any): ExternalViewerDescriptor[] {
  const items = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.viewers)
      ? raw.viewers
      : Array.isArray(raw?.items)
        ? raw.items
        : [];

  return items
    .map(normalizeExternalViewer)
    .filter(Boolean) as ExternalViewerDescriptor[];
}

export async function listExternalViewers(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  opts: ExternalViewerListOptions = {},
): Promise<ExternalViewerDescriptor[]> {
  const params = new URLSearchParams();

  if (opts.objectId !== undefined && opts.objectId !== null) {
    params.set("objectId", String(opts.objectId));
  }

  if (opts.objectKind) {
    params.set("objectKind", opts.objectKind);
  }

  const query = params.toString();
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}/external-viewers` +
    (query ? `?${query}` : "");

  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
    cache: opts.cache,
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch external viewers");
  }

  const raw = await safeJson<any>(response);
  return normalizeExternalViewerList(raw);
}

export async function launchExternalViewer(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  viewerId: string,
  payload: ExternalViewerLaunchPayload = {},
): Promise<ExternalViewerLaunchResult> {
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}` +
    `/external-viewers/${encodeURIComponent(viewerId)}/launch`;

  const response = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to launch external viewer");
  }

  const raw = await safeJson<any>(response);

  return {
    success: Boolean(raw?.success ?? true),
    viewerId: String(raw?.viewerId ?? raw?.viewer_id ?? viewerId),
    message: raw?.message ?? null,
    pid: typeof raw?.pid === "number" ? raw.pid : null,
    data: raw?.data,
    display: raw?.display?.path ? raw.display : null,
  };
}

export async function fetchIntegratedAnalyzeContext(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  opts: AuthenticatedRequestOptions = {},
): Promise<IntegratedAnalyzeContext | null> {
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}/integrated-context`;

  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
    cache: opts.cache ?? "no-store",
  });

  if (response.status === 404 || response.status === 204) return null;

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch integrated analyze context");
  }

  const raw = await safeJson<any>(response);
  return raw && typeof raw === "object" ? (raw as IntegratedAnalyzeContext) : null;
}

export async function fetchTomogramReviewContext(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  opts: AuthenticatedRequestOptions = {},
): Promise<TomogramReviewContext> {
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}/reviews`;

  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
    cache: opts.cache ?? "no-store",
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch tomogram reviews");
  }

  return safeJson<TomogramReviewContext>(response);
}

export async function saveTomogramReviewSchema(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  payload: TomogramReviewSchemaPut,
): Promise<TomogramReviewSchema> {
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}/reviews/schema`;

  const response = await fetchWithAuth(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to save tomogram review schema");
  }

  return safeJson<TomogramReviewSchema>(response);
}

export async function saveTomogramReview(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  scipionItemId: Id,
  payload: TomogramReviewPatch,
): Promise<TomogramReview> {
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}` +
    `/tomograms/${encodeURIComponent(String(scipionItemId))}/review`;

  const response = await fetchWithAuth(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to save tomogram review");
  }

  return safeJson<TomogramReview>(response);
}

export async function createTomogramReviewSubset(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  payload: TomogramReviewSubsetRequest,
): Promise<TomogramReviewSubsetResult> {
  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}` +
    `/outputs/${encodeURIComponent(outputName)}/reviews/subset`;

  const response = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to create tomogram subset");
  }

  return safeJson<TomogramReviewSubsetResult>(response);
}

/* ======================= PROTOCOL ACTIONS ======================= */
export async function renameProtocol(
  projectId: Id,
  protocolId: Id,
  payload: RenameProtocolPayload,
): Promise<ProtocolNode> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/${ACTION_RENAME}`,
    { method: "PUT", body: JSON.stringify({ runName: payload.runName, comment: payload.comment }) },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to rename protocol");
  return safeJson<ProtocolNode>(response);
}

export async function duplicateProtocol(
  projectId: Id,
  items: { id: Id; name?: string }[],
): Promise<ProtocolNode[]> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/duplicate`,
    { method: "POST", body: JSON.stringify({ items }) },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to duplicate protocol(s)");
  return safeJson<ProtocolNode[]>(response);
}

export async function exportProtocols(
  projectId: Id,
  payload: ExportProtocolsRequestPayload,
): Promise<ExportProtocolsResult> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/export`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to export protocols");
  }

  return safeJson<ExportProtocolsResult>(response);
}


export async function exportWorkflowProtocols(
  projectId: Id,
  payload: WorkflowExportRequestPayload,
): Promise<WorkflowExportResult> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/export-workflow`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to export workflow protocols");
  }

  return safeJson<WorkflowExportResult>(response);
}

export async function importWorkflowProtocols(
  projectId: Id,
  payload: WorkflowImportRequestPayload,
): Promise<WorkflowImportResult> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/import-workflow`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to import workflow protocols");
  }

  return safeJson<WorkflowImportResult>(response);
}

export async function deleteProtocol(projectId: Id, protocolIds: Id[]): Promise<any> {
  const response = await fetchWithAuth(
    // The page reloads the project itself: no need for the API to rebuild it.
    `${BASE_URL}/projects/${projectId}/protocols/delete?includeWorkflow=false`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ protocolIds }),
    },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to delete protocol(s)");
  return safeJson<any>(response);
}

export async function restartAll(projectId: Id, protocolId: Id): Promise<any> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/${ACTION_RESTART_ALL}`,
    { method: "POST" },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to restart protocol");
  return safeJson<any>(response);
}

export async function continueAll(projectId: Id, protocolId: Id): Promise<any> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/${ACTION_CONTINUE_ALL}`,
    { method: "POST" },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to continue protocol");
  return safeJson<any>(response);
}

export async function getProtocolWorkflowExecutionPreflight(projectId: Id, protocolId: Id, mode: ProtocolWorkflowExecutionMode): Promise<ProtocolWorkflowExecutionPreflight> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/protocols/${protocolId}/${ACTION_WORKFLOW_EXECUTION}/preflight?mode=${encodeURIComponent(mode)}`, { method: "GET", cache: "no-store" });

  if (!response.ok) throw await toApiError(response, "Failed to prepare workflow execution");

  return safeJson<ProtocolWorkflowExecutionPreflight>(response);
}

export async function executeProtocolWorkflow(projectId: Id, protocolId: Id, protocolClassName: string, params: Record<string, unknown>, mode: ProtocolWorkflowExecutionMode, scope: ProtocolWorkflowExecutionScope): Promise<any> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/protocols/${protocolId}/${ACTION_WORKFLOW_EXECUTION}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ protocolClassName, params, mode, scope }) });

  if (!response.ok) throw await toApiError(response, "Failed to execute workflow");

  return safeJson<any>(response);
}

export async function resetFrom(projectId: Id, protocolId: Id): Promise<any> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/${ACTION_RESET_FROM}?includeWorkflow=false`,
    { method: "POST" },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to reset from protocol");
  return safeJson<any>(response);
}

export async function fetchProtocolSummary(projectId: Id, protocolId: Id): Promise<ProtocolSummary> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/summary`,
    { method: "GET", cache: "no-store" },
  );
  if (!response.ok) throw await toApiError(response, "The summary of the protocol could not be read");
  const raw = await safeJson<any>(response);
  return {
    lines: Array.isArray(raw?.lines) ? raw.lines.map((line: unknown) => String(line ?? "")) : [],
    objects: raw?.objects && typeof raw.objects === "object" ? raw.objects : {},
    hasWarnings: Boolean(raw?.hasWarnings),
  };
}

export async function fetchProtocolFailure(projectId: Id, protocolId: Id): Promise<ProtocolFailure> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/failure`,
    { method: "GET", cache: "no-store" },
  );
  if (!response.ok) throw await toApiError(response, "Why the protocol failed could not be read");
  const raw = await safeJson<any>(response);
  return {
    failed: Boolean(raw?.failed),
    cause: raw?.cause ?? null,
    error: raw?.error ?? null,
    command: raw?.command ?? null,
    traceback: Array.isArray(raw?.traceback) ? raw.traceback : [],
    hasLogs: Boolean(raw?.hasLogs),
  };
}

function runActionsUrl(projectId: Id, protocolId: Id): string {
  return `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/run-actions`;
}

/** The actions a running protocol offers, as the desktop context menu (STOP STREAMING, APPROVE CHECKPOINT…). */
export async function fetchProtocolRunActions(projectId: Id, protocolId: Id): Promise<string[]> {
  const response = await fetchWithAuth(runActionsUrl(projectId, protocolId), { method: "GET", cache: "no-store" });
  if (!response.ok) throw await toApiError(response, "The actions of the protocol could not be read");
  const raw = await safeJson<any>(response);
  return Array.isArray(raw?.actions) ? raw.actions.filter((label: unknown): label is string => typeof label === "string") : [];
}

/** Run one action a running protocol offers: it leaves the file the protocol looks for. */
export async function runProtocolRunAction(projectId: Id, protocolId: Id, action: string): Promise<void> {
  const response = await fetchWithAuth(runActionsUrl(projectId, protocolId), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ action }),
  });
  if (!response.ok) throw await toApiError(response, `"${action}" could not be run`);
}

export async function stopProtocol(projectId: Id, protocolIds: Id[]): Promise<void> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${ACTION_STOP}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ protocolIds }),
    },
  );
  if (!response.ok)
    throw await toApiError(response, "Failed to stop protocol(s)");
  return safeJson<any>(response);
}

function normalizeNextProtocolSuggestions(raw: unknown): NextProtocolSuggestion[] {
  // normalizeNextProtocolSuggestions
  const arr = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === "object" && Array.isArray((raw as any).suggestions))
      ? (raw as any).suggestions
      : [];

  const normalizeOne = (item: any): NextProtocolSuggestion | null => {
    // normalizeOne
    if (!item || typeof item !== "object") return null;

    const protocolName = String(
      item.protocolName ?? item.name ?? item.label ?? item.title ?? "",
    ).trim();

    const protocolClass = String(
      item.protocolClass ?? item.className ?? item.class ?? item.protocolClassName ?? "",
    ).trim();

    const helpValue = item.help ?? item.description ?? item.tooltip ?? null;
    const help = helpValue == null ? undefined : String(helpValue).trim() || undefined;

    const installed = String(
      item.installed ?? item.installState ?? item.state ?? "installed",
    ).trim() || "installed";

    if (!protocolName || !protocolClass) return null;

    return { protocolName, protocolClass, help, installed };
  };

  return arr.map(normalizeOne).filter(Boolean) as NextProtocolSuggestion[];
}


export async function getContextMenuVisibilityPolicy(
  projectId: Id,
): Promise<any> {
  // getContextMenuVisibilityPolicy
  const url = `${BASE_URL}/projects/${projectId}/context-menu-visibility`;
  const res = await fetchWithAuth(url, { method: "GET" });

  // Treat missing endpoint as default "show everything"
  if (res.status === 404 || res.status === 204) {
    return { delete: true, nextSteps: true };
  }

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch context menu visibility policy");
  }

  const raw = await safeJson<any>(res);
  return raw;
}


function isMissingId(value: Id): boolean {
  // isMissingId
  return value == null || value === "undefined" || value === "null";
}

/**
 * Fetch "next protocol" suggestions for a given protocol node.
 * Backend endpoint (recommended):
 *   GET /projects/{projectId}/protocols/{protocolId}/suggestions/next
 *
 * Response can be:
 *   - an array of suggestions
 *   - or { suggestions: [...] }
 */
export async function getNextProtocolSuggestions(
  projectId: Id,
  protocolId: Id,
): Promise<NextProtocolSuggestion[]> {
  // getNextProtocolSuggestions
  if (isMissingId(projectId) || isMissingId(protocolId)) return [];

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/suggestions/next`;
  const res = await fetchWithAuth(url, { method: "GET" });

  // Treat missing endpoint as "no suggestions"
  if (res.status === 404 || res.status === 204) return [];

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch next protocol suggestions");
  }

  const raw = await safeJson<any>(res);
  return normalizeNextProtocolSuggestions(raw);
}


/* ======================= PROTOCOL LOGS ======================= */

type ProtocolLogChannel = {
  id: string;
  label: string;
  order?: number;
};

type ProtocolLogChunk = {
  text: string;
  offset: number;
  done?: boolean;
};

function normalizeProtocolLogChannelsResponse(
  raw: unknown,
): { channels: ProtocolLogChannel[] } {
  // normalizeProtocolLogChannelsResponse
  const toLabel = (meta: any, fallbackId: string): string => {
    // toLabel
    if (typeof meta === "string" && meta.trim()) return meta.trim();
    if (meta == null) return fallbackId;

    const v = meta?.label ?? meta?.name ?? meta?.title ?? fallbackId;
    const s = String(v).trim();
    return s || fallbackId;
  };

  const toOrder = (meta: any): number | undefined => {
    // toOrder
    const v = meta?.order;
    return typeof v === "number" && Number.isFinite(v) ? v : undefined;
  };

  // Case 1: { channels: [...] }
  if (raw && typeof raw === "object" && Array.isArray((raw as any).channels)) {
    const channels = (raw as any).channels
      .map((c: any) => ({
        id: String(c?.id ?? "").trim(),
        label: String(c?.label ?? c?.name ?? c?.title ?? c?.id ?? "").trim(),
        order: toOrder(c),
      }))
      .filter((c: ProtocolLogChannel) => c.id.length > 0 && c.label.length > 0);

    return { channels: sortChannels(channels) };
  }

  // Case 2: [...]
  if (Array.isArray(raw)) {
    const channels = raw
      .map((c: any) => ({
        id: String(c?.id ?? "").trim(),
        label: String(c?.label ?? c?.name ?? c?.title ?? c?.id ?? "").trim(),
        order: toOrder(c),
      }))
      .filter((c: ProtocolLogChannel) => c.id.length > 0 && c.label.length > 0);

    return { channels: sortChannels(channels) };
  }

  // Case 3: { stdout: { label }, stderr: "Errors" }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, any>;

    const channels = Object.keys(obj)
      .map((id) => ({
        id: String(id).trim(),
        label: toLabel(obj[id], id),
        order: toOrder(obj[id]),
      }))
      .filter((c) => c.id.length > 0 && c.label.length > 0);

    return { channels: sortChannels(channels) };
  }

  return { channels: [] };
}


function sortChannels(channels: ProtocolLogChannel[]): ProtocolLogChannel[] {
  // sortChannels
  return [...channels].sort((a, b) => {
    const ao = a.order ?? 0;
    const bo = b.order ?? 0;
    if (ao !== bo) return ao - bo;
    return a.label.localeCompare(b.label);
  });
}

function normalizeProtocolLogsChunkResponse(
  raw: unknown,
): { chunks: Record<string, ProtocolLogChunk> } {
  // normalizeProtocolLogsChunkResponse
  if (!raw || typeof raw !== "object") return { chunks: {} };

  // Case 1: { chunks: { stdout: { text, offset }, ... } }
  const maybeChunks = (raw as any).chunks;
  if (maybeChunks && typeof maybeChunks === "object") {
    return { chunks: maybeChunks as Record<string, ProtocolLogChunk> };
  }

  // Case 2: { stdout: { text, offset }, stderr: { text, offset } }
  const obj = raw as Record<string, any>;
  const keys = Object.keys(obj);
  const looksLikeChunks = keys.some((k) => {
    const v = obj[k];
    return v && typeof v === "object" && typeof v.text === "string" && typeof v.offset === "number";
  });

  if (looksLikeChunks) {
    return { chunks: obj as Record<string, ProtocolLogChunk> };
  }

  return { chunks: {} };
}

/**
 * Fetch dynamic log channels for a protocol.
 * Recommended backend endpoint:
 *   GET /projects/{projectId}/protocols/{protocolId}/logs/channels
 */
export async function fetchProtocolLogChannels(
  projectId: Id,
  protocolId: Id,
): Promise<ProtocolLogChannelsResponse> {
  // fetchProtocolLogChannels
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/logs/channels`;

  const res = await fetchWithAuth(url, { method: "GET" });

  // Treat missing logs as empty
  if (res.status === 404 || res.status === 204) {
    return { channels: [] };
  }

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch protocol log channels");
  }

  const raw = await safeJson<any>(res);
  return normalizeProtocolLogChannelsResponse(raw);
}

/**
 * Fetch incremental log chunks using per-channel offsets.
 * Recommended backend endpoint:
 *   POST /projects/{projectId}/protocols/{protocolId}/logs/chunk
 * Body:
 *   { offsets: { stdout: 123, stderr: 0 }, limit?: 20000 }
 */
export async function fetchProtocolLogSearch(
  projectId: Id,
  protocolId: Id,
  channel: string,
  query: string,
  opts: import("@/services/ProjectService").ProtocolLogSearchOptions = {},
): Promise<import("@/services/ProjectService").ProtocolLogSearchResponse> {
  if (!["stdout", "stderr", "schedule"].includes(channel)) {
    throw new Error("Invalid protocol log channel");
  }
  if (!query.trim()) throw new Error("Search query cannot be empty");
  const params = new URLSearchParams({ channel, query });
  if (opts.startOffset !== undefined) params.set("startOffset", String(opts.startOffset));
  if (opts.maxMatches !== undefined) params.set("maxMatches", String(opts.maxMatches));
  if (opts.maxScanBytes !== undefined) params.set("maxScanBytes", String(opts.maxScanBytes));
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/logs/search?${params}`;
  const res = await fetchWithAuth(url, { method: "GET", signal: opts.signal });
  if (!res.ok) throw await toApiError(res, "Failed to search protocol logs");
  return await safeJson<import("@/services/ProjectService").ProtocolLogSearchResponse>(res);
}

export async function fetchProtocolLogRaw(
  projectId: Id,
  protocolId: Id,
  channel: string,
): Promise<Blob> {
  if (!["stdout", "stderr", "schedule"].includes(channel)) {
    throw new Error("Invalid protocol log channel");
  }
  const params = new URLSearchParams({ channel });
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/logs/raw?${params}`;
  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) throw await toApiError(res, "Failed to copy the full protocol log");
  // Keep raw bytes intact, including UTF-8 characters split across stream blocks.
  return new Blob([await res.blob()], { type: "text/plain" });
}

export async function fetchProtocolLogWindow(
  projectId: Id,
  protocolId: Id,
  channel: string,
  opts: { endOffset?: number; maxBytes?: number; signal?: AbortSignal } = {},
): Promise<import("@/services/ProjectService").ProtocolLogWindowResponse> {
  if (!["stdout", "stderr", "schedule"].includes(channel)) {
    throw new Error("Invalid protocol log channel");
  }
  const params = new URLSearchParams({ channel });
  if (opts.endOffset !== undefined) params.set("endOffset", String(opts.endOffset));
  if (opts.maxBytes !== undefined) params.set("maxBytes", String(opts.maxBytes));
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/logs/window?${params}`;
  const res = await fetchWithAuth(url, { method: "GET", signal: opts.signal });
  if (!res.ok) throw await toApiError(res, "Failed to fetch protocol log window");
  return await safeJson<import("@/services/ProjectService").ProtocolLogWindowResponse>(res);
}

export async function fetchProtocolLogsChunk(
  projectId: Id,
  protocolId: Id,
  offsets: ProtocolLogOffsets,
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<ProtocolLogsChunkResponse> {
  // fetchProtocolLogsChunk
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/logs/chunk`;

  const payload = {
    offsets: offsets ?? {},
    limit: typeof opts.limit === "number" ? opts.limit : undefined,
  };

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: opts.signal,
  });



  // Treat missing logs as empty
  if (res.status === 404 || res.status === 204) {
    return { chunks: {} };
  }

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch protocol logs chunk");
  }

  const raw = await safeJson<any>(res);
  return normalizeProtocolLogsChunkResponse(raw);
}


/* ======================= Remote FS / Previews ======================= */
export interface RemoteEntry {
  name: string;
  path: string;
  isDir: boolean;
  size?: number;
  mime?: string;
}
export interface RemoteListing {
  items: RemoteEntry[];
}

export type ResolveBrowserPathsResult = {
  rootAbs?: string; // absolute root boundary
  startPath?: string; // relative-to-root preferred ("" means root); absolute allowed
  protocolRoot?: string; // relative preferred; absolute allowed
  projectRootAbs?: string | null; // the project folder, absolute
  allowedRoots?: string[] | null; // the only folders reachable, when limited
  dataRoots?: string[] | null; // among them, the data folders
};

function scopeQuery(opts?: BrowseOptions): string {
  return opts?.scope && opts.scope !== "project" ? `&scope=${encodeURIComponent(opts.scope)}` : "";
}

export async function resolveBrowserPaths(
  projectId: Id,
  protocolId: Id,
  opts?: BrowseOptions,
): Promise<ResolveBrowserPathsResult> {
  if (!protocolId || protocolId === "undefined" || protocolId === "null") {
    protocolId = "fake-protocol-id-for-browser-paths-resolution";
  }
  const query = scopeQuery(opts).replace(/^&/, "?");
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/start-path${query}`,
  );
  if (!res.ok) throw await toApiError(res, "Failed to resolve browser paths");

  const j = await safeJson<ResolveBrowserPathsResult>(res);
  if (!j?.rootAbs) throw new Error("The server did not say where to browse");
  return {
    rootAbs: j.rootAbs,
    startPath: j.startPath ?? "",
    protocolRoot: j.protocolRoot,
    projectRootAbs: j.projectRootAbs ?? null,
    allowedRoots: j.allowedRoots ?? null,
    dataRoots: j.dataRoots ?? null,
  };
}

// supportNewAndLegacyFsListResponses
export type ListProtocolDirResponse = RemoteEntry[] | RemoteListing;

export async function listProtocolDir(
  projectId: Id,
  protocolId: Id,
  path: string,
  opts?: BrowseOptions,
): Promise<ListProtocolDirResponse> {
  if (!protocolId || protocolId === "undefined" || protocolId === "null") {
    protocolId = "fake-protocol-id-for-browser-paths-resolution";
  }
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/list?path=${encodeURIComponent(
      path,
    )}${scopeQuery(opts)}`,
    { signal: opts?.signal },
  );
  if (!res.ok) throw await toApiError(res, "Failed to list directory");
  return await safeJson<ListProtocolDirResponse>(res);
}

export async function listRemoteDirectory(
  projectId: Id,
  protocolId: Id,
  path: string,
  opts?: BrowseOptions,
): Promise<RemoteEntry[]> {
  const payload = await listProtocolDir(projectId, protocolId, path, opts);

  // normalizeFsListResponse
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.items) ? payload.items : [];
}

export async function previewProtocolText(
  projectId: Id,
  protocolId: Id,
  path: string,
): Promise<string> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/preview2?path=${encodeURIComponent(
      path,
    )}`,
  );
  if (!res.ok) throw await toApiError(res, "Failed to preview file");
  return await res.text();
}

export function buildProtocolDownloadUrl(
  projectId: Id,
  protocolId: Id,
  path: string,
  inline = false,
  opts?: BrowseOptions,
): string {
  const q = inline ? "&inline=true" : "";
  return `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/download?path=${encodeURIComponent(
    path,
  )}${q}${scopeQuery(opts)}`;
}

/**
 * A short-lived signed link to download one file: the browser downloads it on
 * its own (streamed to disk, with progress, resumable if the connection drops).
 */
export async function createProtocolDownloadLink(
  projectId: Id,
  protocolId: Id,
  path: string,
  opts?: BrowseOptions,
): Promise<string> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${encodeURIComponent(String(protocolId))}/fs/download-link`,
    { method: "POST", body: JSON.stringify({ path, scope: opts?.scope ?? "project" }) },
  );
  if (!res.ok) throw await toApiError(res, "The file could not be downloaded");
  const raw = await safeJson<{ url?: string }>(res);
  if (!raw?.url) throw new Error("The server did not give a download link");
  return `${BASE_URL}${raw.url}`;
}

export type UploadedFile = { name: string; path: string; absPath: string; size: number };
export type UploadOptions = { onProgress?: (sent: number, total: number) => void; signal?: AbortSignal };

const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
// A chunk that fails (a dropped connection) is sent again, from what the server says it has
const UPLOAD_CHUNK_ATTEMPTS = 5;
const UPLOAD_RETRY_DELAY_MS = 2000;

function waitOrAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("Upload cancelled", "AbortError"));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Upload cancelled", "AbortError"));
    }, { once: true });
  });
}

/**
 * Upload a file from the user's computer into the project's Uploads folder: in
 * chunks, resuming after a dropped connection; cancelling drops what was sent.
 */
export async function uploadProjectFile(projectId: Id, file: File, opts: UploadOptions = {}): Promise<UploadedFile> {
  const base = `${BASE_URL}/projects/${projectId}/uploads`;
  const start = await fetchWithAuth(base, {
    method: "POST", body: JSON.stringify({ name: file.name, size: file.size }), signal: opts.signal,
  });
  if (!start.ok) throw await toApiError(start, "The file could not be uploaded");
  const { uploadId } = (await safeJson<{ uploadId: string }>(start)) ?? ({} as { uploadId: string });
  if (!uploadId) throw new Error("The server did not open the upload");
  const url = `${base}/${encodeURIComponent(uploadId)}`;

  try {
    let offset = 0;
    opts.onProgress?.(0, file.size);
    while (offset < file.size) {
      const end = Math.min(offset + UPLOAD_CHUNK_BYTES, file.size);
      let attempt = 0;
      for (;;) {
        try {
          const res = await fetchWithAuth(`${url}?offset=${offset}`, {
            method: "PUT", body: file.slice(offset, end),
            headers: { "Content-Type": "application/octet-stream" }, signal: opts.signal,
          });
          if (res.ok) {
            offset = end;
            break;
          }
          if (res.status !== 409) throw await toApiError(res, "The file could not be uploaded");
        } catch (error) {
          if (opts.signal?.aborted || error instanceof ApiError) throw error;
          if (++attempt >= UPLOAD_CHUNK_ATTEMPTS) throw error;
          await waitOrAbort(UPLOAD_RETRY_DELAY_MS, opts.signal);
        }
        // Go on from what the server has (a chunk may have arrived before the connection dropped)
        const status = await fetchWithAuth(url, { signal: opts.signal });
        if (!status.ok) throw await toApiError(status, "The upload was lost on the server");
        offset = Number((await safeJson<{ received?: number }>(status))?.received ?? 0);
        break;
      }
      opts.onProgress?.(offset, file.size);
    }
    const done = await fetchWithAuth(`${url}/complete`, { method: "POST", signal: opts.signal });
    if (!done.ok) throw await toApiError(done, "The file could not be uploaded");
    const raw = await safeJson<UploadedFile>(done);
    if (!raw?.absPath) throw new Error("The server did not say where the file went");
    return raw;
  } catch (error) {
    // A cancelled or failed upload leaves nothing on the server
    void fetchWithAuth(url, { method: "DELETE" }).catch(() => undefined);
    throw error;
  }
}

export async function fetchProtocolInlinePreviewBlob(
  projectId: Id,
  protocolId: Id,
  relPath: string,
): Promise<{ blob: Blob; meta: any }> {
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/download?path=${encodeURIComponent(
    relPath,
  )}&inline=1`;
  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) throw new Error(`Preview failed: ${res.status}`);

  const blob = await res.blob();
  const mime = res.headers.get("X-Preview-Mime") || "";
  const width = res.headers.get("X-Preview-Width");
  const height = res.headers.get("X-Preview-Height");
  const depth = res.headers.get("X-Preview-Depth");
  const sizeBytes = res.headers.get("X-Preview-SizeBytes");
  const voxelHeader = res.headers.get("X-Preview-VoxelSize");
  const note = res.headers.get("X-Preview-Note") || "";

  let voxelSize: [number, number, number] | undefined;
  if (voxelHeader) {
    const parts = voxelHeader.split(",").map((p) => Number(p.trim()));
    if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
      voxelSize = [parts[0], parts[1], parts[2]];
    }
  }
  const meta = {
    mime,
    width: width ? Number(width) : undefined,
    height: height ? Number(height) : undefined,
    depth: depth ? Number(depth) : undefined,
    sizeBytes: sizeBytes ? Number(sizeBytes) : undefined,
    voxelSize,
    note,
  };
  return { blob, meta };
}

export interface PreviewMeta {
  mime?: string;
  width?: number;
  height?: number;
  depth?: number;
  sizeBytes?: number;
  voxelSize?: number[];
  note?: string;
  type?: string;
  mode?: string;
  columnsHeader?: string;
  rowCount?: number;
}

export type DatabaseSummaryItem = {
  key: string;
  value: unknown;
};

export type DatabaseTablePreview = {
  name: string;
  type?: string;
  rows?: number | null;
  columns?: number;
  columnPreview?: Array<{
    name: string;
    type?: string;
    notNull?: boolean;
    primaryKey?: boolean;
  }>;
};

export type DatabaseSamplePreview = {
  table?: string;
  columns: string[];
  rows: Array<Array<string | number | null>>;
  truncated?: boolean;
};

export type RemoteDatabasePreview = {
  engine?: string;
  readable?: boolean;
  isScipion?: boolean;
  objectClass?: string | null;
  objectCount?: number | null;
  summary?: DatabaseSummaryItem[];
  tables?: DatabaseTablePreview[];
  sample?: DatabaseSamplePreview | null;
  warnings?: string[];
  scipion?: {
    objectClass?: string | null;
    objectCount?: number | null;
    reader?: string;
    summary?: DatabaseSummaryItem[];
    sample?: {
      columns?: string[];
      rows?: Array<Record<string, unknown>>;
    };
  };
};

export interface PreviewSourceBlob {
  sourceType: "blob";
  blob: Blob;
  objectUrl: string;
}

function inferKindFromContentType(contentType: string): PreviewKind {
  const ct = normalizeMime(contentType);
  if (ct.startsWith("image/")) return "image";
  if (ct.startsWith("text/")) return "text";
  if (ct === "application/json") return "table"; // bestEffortFallback
  return "binary";
}

export interface RemoteEntryPreview {
  kind: PreviewKind;

  // semanticMime: what the file "is" (X-Preview-Mime preferred)
  semanticMime: string;

  // payloadMime: what the HTTP body actually is (Content-Type)
  payloadMime: string;

  meta: PreviewMeta;
  truncated: boolean;

  note?: string;

  // Text payload
  text?: string;
  language?: string;

  // Table payload
  columns?: string[];
  rows?: (string | number | null)[][];

  // Blob payload (image/volume/binary)
  source?: PreviewSourceBlob;

  // Database payload
  database?: RemoteDatabasePreview;
}

function normalizeMime(value: string): string {
  return (value || "").split(";")[0].trim().toLowerCase();
}

function getTruncated(headers: Headers): boolean {
  const v = (headers.get("X-Preview-Truncated") || "").toLowerCase().trim();
  return v === "1" || v === "true" || v === "yes";
}


export function disposeRemoteEntryPreview(preview: RemoteEntryPreview | null): void {
  // revokeObjectUrlToAvoidLeaks
  const objectUrl = preview?.source?.objectUrl;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
}

// types.ts (or wherever previewRemoteEntry lives)
type PreviewKind = "none" | "text" | "table" | "image" | "volume" | "binary" | "database";

export async function previewRemoteEntry(
  projectId: Id,
  protocolId: Id,
  path: string,
  opts?: BrowseOptions,
): Promise<any> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/preview?path=${enc(path)}${scopeQuery(opts)}`;

  const res = await fetchWithAuth(url, { method: "GET", cache: "no-store", signal: opts?.signal });

  if (res.status === 404 || res.status === 204 || res.status === 415) return null;

  if (!res.ok) {
    throw await toApiError(res, "Failed to preview remote entry");
  }

  const contentTypeRaw = res.headers.get("Content-Type") || "application/octet-stream";
  const payloadMime = normalizeMime(contentTypeRaw);

  const previewSchemaRaw = (res.headers.get("X-Preview-Schema") || "").trim();
  const previewSchema = previewSchemaRaw.toLowerCase();

  const hasPreviewHeaders = Boolean(
    res.headers.get("X-Preview-Kind") ||
    res.headers.get("X-Preview-Mime") ||
    res.headers.get("X-Preview-ResponseMime") ||
    res.headers.get("X-Preview-Name"),
  );

  // scipionIsTheGoodOne
  const isScipionPreview = previewSchema === "scipion" || (previewSchema === "" && hasPreviewHeaders);

  if (!isScipionPreview) {
    const coerced = await coerceNonScipionResponse(res, payloadMime);
    return finalizePreviewForGui(coerced);
  }

  const meta = parseMeta(res.headers) as any;
  const truncated = getTruncated(res.headers);

  const kind: PreviewKind = (meta.kind as PreviewKind) || inferKindFromContentType(payloadMime);

  const semanticMime = normalizeMime(meta.mime || "") || payloadMime;
  const responseMime = normalizeMime(meta.responseMime || "") || payloadMime;

  // kindDrivenHandling
  if (kind === "none") {
    return finalizePreviewForGui({
      kind,
      mime: semanticMime,
      meta,
      truncated,
      note: meta.note || "No preview available.",
    });
  }

  if (responseMime === "application/pdf") {
    return finalizePreviewForGui({
      kind: "none",
      mime: semanticMime,
      meta,
      truncated,
      note: meta.note || "PDF preview is not available in this dialog.",
    });
  }

  if (kind === "text") {
    const text = await res.text();
    return finalizePreviewForGui({ kind, mime: semanticMime, meta, truncated, text });
  }

  if (kind === "table") {
    const data = await safeJson<any>(res);

    const columns =
      Array.isArray(data?.columns)
        ? data.columns.map((c: any) => String(c))
        : typeof meta.columnsHeader === "string"
          ? meta.columnsHeader.split(",").map((s: string) => s.trim()).filter(Boolean)
          : [];

    const rawRows: any[] = Array.isArray(data?.rows) ? data.rows : [];
    const rows = rawRows.map((r: any) =>
      Array.isArray(r)
        ? r.map((cell: any) => {
          if (cell == null) return null;
          if (typeof cell === "number") return Number.isFinite(cell) ? cell : String(cell);
          if (typeof cell === "string") return cell;
          if (typeof cell === "boolean") return cell ? 1 : 0;
          return String(cell);
        })
        : [],
    );

    // STAR/XMD files: one block per data_ block.
    const blocks = Array.isArray(data?.blocks)
      ? data.blocks.map((block: any) => ({
        name: String(block?.name ?? ""),
        kind: block?.kind === "pairs" ? "pairs" : "loop",
        columns: Array.isArray(block?.columns) ? block.columns.map((c: any) => String(c)) : [],
        rows: Array.isArray(block?.rows) ? block.rows.map((r: any) => (Array.isArray(r) ? r.map((c: any) => (c == null ? null : String(c))) : [])) : [],
        totalRows: typeof block?.totalRows === "number" ? block.totalRows : null,
        truncated: block?.truncated === true,
      }))
      : undefined;

    return finalizePreviewForGui({
      kind, mime: semanticMime, meta, truncated, columns, rows, blocks,
      format: typeof data?.format === "string" ? data.format : undefined,
    });
  }

  if (kind === "database") {
    const data = await safeJson<any>(res);

    return finalizePreviewForGui({
      kind,
      mime: semanticMime,
      meta: data?.meta && typeof data.meta === "object" ? data.meta : meta,
      truncated,
      database: data?.database && typeof data.database === "object" ? data.database : undefined,
      note: typeof data?.note === "string" ? data.note : undefined,
    });
  }

  // image | volume | binary -> blob
  const blob = await res.blob();

  return finalizePreviewForGui({
    kind,
    mime: semanticMime,
    meta,
    truncated,
    source: { sourceType: "blob", blob },
  });
}

async function coerceNonScipionResponse(res: Response, payloadMime: string): Promise<any> {
  const normalized = normalizeMime(payloadMime) || "application/octet-stream";
  const isJson = normalized === "application/json" || normalized.endsWith("+json");

  // nonJsonFallback
  if (!isJson) {
    const isTextLike =
      normalized.startsWith("text/") ||
      normalized === "application/xml" ||
      normalized === "application/x-yaml" ||
      normalized === "text/x-log";

    if (isTextLike) {
      const text = await res.text();
      return { kind: "text", mime: normalized || "text/plain", meta: {}, truncated: false, text };
    }

    const blob = await res.blob();
    return {
      kind: inferKindFromContentType(normalized),
      mime: normalized,
      meta: {},
      truncated: false,
      source: { sourceType: "blob", blob },
    };
  }
  // jsonPureContract
  const data = await safeJson<any>(res);

  const kind: PreviewKind =
    (typeof data?.kind === "string" ? (data.kind as PreviewKind) : null) ||
    inferKindFromContentType(normalized);

  const mime =
    normalizeMime(data?.mime || "") ||
    normalizeMime(data?.source?.mime || "") ||
    normalized;

  const meta = data?.meta && typeof data.meta === "object" ? data.meta : {};
  const truncated = Boolean(data?.truncated);

  if (kind === "none") {
    return {
      kind,
      mime,
      meta,
      truncated,
      note: typeof data?.note === "string" ? data.note : "No preview available.",
    };
  }

  if (kind === "text") {
    const text =
      typeof data?.text === "string"
        ? data.text
        : data?.json != null
          ? JSON.stringify(data.json, null, 2)
          : JSON.stringify(data, null, 2);

    return { kind, mime, meta, truncated, text };
  }

  if (kind === "table") {
    const columns = Array.isArray(data?.columns) ? data.columns.map((c: any) => String(c)) : [];
    const rows = Array.isArray(data?.rows) ? data.rows : [];
    return { kind, mime, meta, truncated, columns, rows };
  }

  if (kind === "database") {
    return {
      kind,
      mime,
      meta,
      truncated,
      database: data?.database && typeof data.database === "object" ? data.database : undefined,
      note: typeof data?.note === "string" ? data.note : undefined,
    };
  }

  // image|volume|binary: keepSourceAsIsHere; finalizePreviewForGui will normalize base64->blob
  return {
    kind,
    mime,
    meta,
    truncated,
    source: data?.source,
  };
}

function finalizePreviewForGui(preview: any): any {
  if (!preview || typeof preview !== "object") return preview;

  const source = preview.source;
  // base64ToBlobNormalization
  if (!source || typeof source !== "object") return preview;

  const sourceType = String(source.sourceType || "").toLowerCase();

  // alreadyBlob
  if (sourceType === "blob" && source.blob instanceof Blob) return preview;

  if (sourceType === "base64" && typeof source.dataBase64 === "string") {
    const effectiveMime =
      normalizeMime(source.mime || "") ||
      normalizeMime(preview.mime || "") ||
      "application/octet-stream";

    try {
      const blob = base64ToBlob(source.dataBase64, effectiveMime);
      return {
        ...preview,
        source: { sourceType: "blob", blob },
      };
    } catch (e: any) {
      return {
        ...preview,
        kind: "none",
        note: `Invalid base64 payload: ${String(e?.message || e)}`,
        meta: { ...(preview.meta || {}), base64Error: true },
      };
    }
  }

  return preview;
}

function base64ToBlob(dataBase64OrDataUrl: string, mime: string): Blob {
  // extractBase64Payload
  let base64 = (dataBase64OrDataUrl || "").trim();

  // handleDataUrlPrefix
  if (base64.startsWith("data:")) {
    const commaIndex = base64.indexOf(",");
    if (commaIndex >= 0) base64 = base64.slice(commaIndex + 1);
  }

  // normalizeUrlSafeBase64
  base64 = base64.replace(/-/g, "+").replace(/_/g, "/");

  // addPaddingIfNeeded
  const mod = base64.length % 4;
  if (mod === 2) base64 += "==";
  else if (mod === 3) base64 += "=";

  const binaryStr = atob(base64);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);

  for (let i = 0; i < len; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }

  return new Blob([bytes], { type: mime || "application/octet-stream" });
}

export async function writeRemoteFile(
  projectId: Id,
  protocolId: Id,
  payload: WriteRemoteFilePayload,
): Promise<WriteRemoteFileResult> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/fs/write`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to write remote file");
  }

  return safeJson<WriteRemoteFileResult>(response);
}

/**
 * Fetch PSD image for a CTF tomo view given its stack spec (for example "3@/path/TS_1.mrc").
 * The spec string is sent as-is so the backend can interpret slice@index semantics.
 */
export async function fetchCTFPsdImage(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  spec: string,
  opts: FetchImageSliceOptions = {},
): Promise<Blob> {
  const {
    size = 512,
    format = "png",
    applyTransform = false,
    signal,
  } = opts;

  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/ctftomo/psd`;

  const params = new URLSearchParams();
  // IMPORTANT: we send the spec string as-is so the backend receives "3@/path/to/file.mrc"
  params.set("spec", spec);
  params.set("size", String(size));
  params.set("fmt", format);
  params.set("applyTransform", String(applyTransform));

  const url = `${base}?${params.toString()}`;

  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to render CTF PSD image");
  }

  // Return the raw Blob so the viewer can manage its own ObjectURL
  const blob = await res.blob();
  return blob;
}


/* ======================= Output preview (tables/pdfs/etc.) ======================= */
export type PreviewResult =
  | { kind: "image"; url: string; meta: any; downloadUrl: string }
  | { kind: "pdf"; url: string; meta: any; downloadUrl: string }
  | { kind: "table"; data: { columns: string[]; rows: any[] }; meta: any; downloadUrl: string }
  | { kind: "sqlite"; data: any; meta: any; downloadUrl: string }
  | { kind: "archive"; data: any; meta: any; downloadUrl: string }
  | { kind: "text"; text: string; meta: any; downloadUrl: string }
  | { kind: "binary"; url: string; meta: any; downloadUrl: string };

function parseMeta(h: Headers) {
  const num = (v: string | null) => (v != null && v !== "" ? Number(v) : undefined);
  const parseVoxel = (s: string | null) => (s ? s.split(",").map((x) => Number(x)) : undefined);

  return {
    kind: h.get("X-Preview-Kind") || undefined,
    name: h.get("X-Preview-Name") || undefined,

    // semanticMime: what the file "is"
    mime: h.get("X-Preview-Mime") || undefined,

    // responseMime: what the HTTP body actually is (optional but very useful)
    responseMime: h.get("X-Preview-ResponseMime") || undefined,

    width: num(h.get("X-Preview-Width")),
    height: num(h.get("X-Preview-Height")),
    depth: num(h.get("X-Preview-Depth")),

    thumbWidth: num(h.get("X-Preview-ThumbWidth")),
    thumbHeight: num(h.get("X-Preview-ThumbHeight")),

    sizeBytes: num(h.get("X-Preview-SizeBytes")),
    voxelSize: parseVoxel(h.get("X-Preview-VoxelSize")),

    note: h.get("X-Preview-Note") || undefined,

    // keepTheseIfYouStillUseThemElseRemove
    type: h.get("X-Preview-Type") || undefined,
    mode: h.get("X-Preview-Mode") || undefined,
    columnsHeader: h.get("X-Preview-Columns") || undefined,
    rowCount: num(h.get("X-Preview-RowCount")),
  };
}


async function buildPreviewResult(
  res: Response,
  baseDownloadUrl: string,
): Promise<PreviewResult> {
  const ct = (res.headers.get("Content-Type") || "").toLowerCase();
  const meta = parseMeta(res.headers);
  const downloadUrl = baseDownloadUrl;
  if (!res.ok) {
    try {
      const asJson = await res.json();
      throw new Error(asJson?.detail || JSON.stringify(asJson));
    } catch {
      throw new Error(`HTTP ${res.status}`);
    }
  }
  if (ct.startsWith("image/")) {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    return { kind: "image", url, meta, downloadUrl };
  }
  if (ct.includes("application/pdf")) {
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    return { kind: "pdf", url, meta, downloadUrl };
  }
  if (ct.includes("application/json")) {
    const data = await res.json();
    if (meta.type === "table") {
      const columns =
        data.columns ||
        (meta.columnsHeader
          ? meta.columnsHeader.split(",").filter(Boolean)
          : []);
      return {
        kind: "table",
        data: { columns, rows: data.rows || [] },
        meta,
        downloadUrl,
      };
    }
    if (meta.type === "sqlite")
      return { kind: "sqlite", data, meta, downloadUrl };
    if (meta.type === "archive")
      return { kind: "archive", data, meta, downloadUrl };
    return {
      kind: "text",
      text: JSON.stringify(data, null, 2),
      meta,
      downloadUrl,
    };
  }
  if (ct.startsWith("text/")) {
    const text = await res.text();
    return { kind: "text", text, meta, downloadUrl };
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  return { kind: "binary", url, meta, downloadUrl };
}

export async function fetchOutputPreview(
  projectId: Id,
  protocolId: string | number,
  outputName: string,
  opts?: { table?: string; signal?: AbortSignal },
): Promise<PreviewResult> {
  const enc = encodeURIComponent;
  const qp: string[] = ["inline=true"];
  if (opts?.table) qp.push(`table=${enc(opts.table)}`);
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputpreview/${enc(
    outputName,
  )}`;
  const url = qp.length ? `${base}?${qp.join("&")}` : base;
  const downloadUrl = `${base}?inline=false`;
  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts?.signal,
  });
  if (!response.ok)
    throw await toApiError(response, "Failed previewing the output");
  return buildPreviewResult(response, downloadUrl);
}

/* ======================= Analyze Results: FSC ======================= */

export async function fetchFscRows(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<FscPoint[]> {
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/fsc/rows`;

  const res = await fetchWithAuth(url, { method: "GET" });

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch FSC rows");
  }

  const raw = await safeJson<any>(res);
  return raw;
}

/* ======================= Analyze Results: Volumes ======================= */
/** Discover members of a persisted Scipion Set, without making item Pointers. */
export async function listPointerSelectableSetItemsPage(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  options: PointerSelectableSetItemsOptions = {},
): Promise<PointerSelectableSetItemsPage> {
  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${enc(String(projectId))}/protocols/${enc(
    String(protocolId),
  )}/outputs/${enc(outputName)}/pointer-items`;

  const params = new URLSearchParams();
  if (options.cursor != null && options.cursor !== "") {
    params.set("cursor", options.cursor);
  }
  if (options.limit != null) {
    params.set("limit", String(options.limit));
  }
  // Opt-in only: legacy metadata requests must not send this parameter.
  if (options.includePointerValues === true) {
    params.set("includePointerValues", "true");
  }
  const query = params.toString();
  const url = query ? `${base}?${query}` : base;

  const response = await fetchWithAuth(url, {
    method: "GET",
    cache: "no-store",
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to list Scipion Set items");
  }

  // Preserve ScipionAPI-authored IDs, cursors and optional native values
  // verbatim. Never synthesize a Pointer from metadata in the frontend.
  return safeJson<PointerSelectableSetItemsPage>(response);
}

export async function listOutputVolumes(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<any[]> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes`;
  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) throw await toApiError(res, "Failed to list output volumes");
  return safeJson<any[]>(res);
}

export async function getVolumeInfo(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
): Promise<any> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/info`;
  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok)
    throw await toApiError(res, "Failed to fetch volume histogram");
  return safeJson<any>(res);
}

export async function getVolumeHistogram(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  opts: {
    bins?: number;
    rangeMin?: number;
    rangeMax?: number;
  } = {},
): Promise<any> {
  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/histogram`;

  const params = new URLSearchParams();
  if (opts.bins != null) params.set("bins", String(opts.bins));
  if (opts.rangeMin != null) params.set("min", String(opts.rangeMin));
  if (opts.rangeMax != null) params.set("max", String(opts.rangeMax));

  const url = params.toString() ? `${base}?${params.toString()}` : base;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok)
    throw await toApiError(res, "Failed to fetch volume histogram");
  return safeJson<any>(res);
}

/** IMPORTANT: only 'cmap=' is sent. */
export async function buildVolumeSliceUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  sliceIndex: number,
  opts?: {
    axis?: "z" | "y" | "x";
    cmap?: string;
    normalize?: "minmax" | "zscore" | "none";
    windowMin?: number;
    windowMax?: number;
    scale?: number;
  },
): Promise<string> {
  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/slice`;
  const qp: string[] = [`index=${sliceIndex}`];
  if (opts?.axis) qp.push(`axis=${opts.axis}`);
  if (opts?.cmap) qp.push(`cmap=${enc(opts.cmap)}`); // ONLY cmap
  if (opts?.normalize) qp.push(`normalize=${opts.normalize}`);
  if (
    typeof opts?.windowMin === "number" &&
    Number.isFinite(opts.windowMin)
  ) {
    qp.push(`windowMin=${enc(String(opts.windowMin))}`);
  }

  if (
    typeof opts?.windowMax === "number" &&
    Number.isFinite(opts.windowMax)
  ) {
    qp.push(`windowMax=${enc(String(opts.windowMax))}`);
  }
  if (typeof opts?.scale === "number") qp.push(`scale=${opts.scale}`);
  const url = `${base}?${qp.join("&")}`;
  // Opt into normal browser HTTP caching (fetchWithAuth defaults to
  // no-store): the backend serves this with an ETag + Cache-Control, so
  // the browser can revalidate instead of always doing a full round trip.
  const res = await fetchWithAuth(url, { method: "GET", cache: "default" });
  if (!res.ok) throw await toApiError(res, "Failed to render volume slice");
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function fetchVolumeSliceObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  sliceIndex: number,
  opts?: {
    axis?: "z" | "y" | "x";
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
  },
): Promise<{ url: string; meta: any; revoke: () => void }> {
  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/slice`;
  const qp: string[] = [`index=${sliceIndex}`];
  if (opts?.axis) qp.push(`axis=${opts.axis}`);
  if (opts?.cmap) qp.push(`cmap=${enc(opts.cmap)}`); // ONLY cmap
  if (opts?.normalize) qp.push(`normalize=${opts.normalize}`);
  if (
    typeof opts?.windowMin === "number" &&
    Number.isFinite(opts.windowMin)
  ) {
    qp.push(`windowMin=${enc(String(opts.windowMin))}`);
  }

  if (
    typeof opts?.windowMax === "number" &&
    Number.isFinite(opts.windowMax)
  ) {
    qp.push(`windowMax=${enc(String(opts.windowMax))}`);
  }
  if (typeof opts?.scale === "number") qp.push(`scale=${opts.scale}`);
  if (opts?.format) qp.push(`format=${opts.format}`);
  if (typeof opts?.thumb === "number") qp.push(`thumb=${opts.thumb}`);
  if (typeof opts?.fast === "boolean")
    qp.push(`fast=${opts.fast ? "1" : "0"}`);
  if (typeof opts?.quality === "number")
    qp.push(`quality=${opts.quality}`);
  const url = `${base}?${qp.join("&")}`;

  // Same ETag/Cache-Control revalidation opt-in as buildVolumeSliceUrl above.
  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "default",
    signal: opts?.signal,
  });
  if (!res.ok) throw await toApiError(res, "Failed to render volume slice");

  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const meta = {
    mime:
      res.headers.get("X-Preview-Mime") ||
      res.headers.get("Content-Type"),
    width:
      Number(res.headers.get("X-Preview-Width") || "") || undefined,
    height:
      Number(res.headers.get("X-Preview-Height") || "") || undefined,
    depth:
      Number(res.headers.get("X-Preview-Depth") || "") || undefined,
    cmap: res.headers.get("X-Preview-Colormap") || undefined,
    format: res.headers.get("X-Preview-Format") || undefined,
    voxelSize: res.headers
      .get("X-Preview-VoxelSize")
      ?.split(",")
      .map(Number),
    note: res.headers.get("X-Preview-Note") || undefined,
  };
  const revoke = () => URL.revokeObjectURL(objUrl);
  return { url: objUrl, meta, revoke };
}

export async function fetchVolumeSlicesBatch(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  opts: {
    items: Array<{ axis: "z" | "y" | "x"; index: number }>;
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
  },
): Promise<{
  volumeId: string;
  fmt: string;
  items: Array<{
    axis: "z" | "y" | "x";
    index: number;
    contentType?: string | null;
    dataUrl: string;
    width?: number;
    height?: number;
  }>;
  errors: Array<{ axis: string; index: number; error: string }>;
}> {
  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/slice/batch`;

  const body = {
    items: Array.isArray(opts.items)
      ? opts.items.map((item) => ({ axis: item.axis, index: item.index }))
      : [],
    cmap: opts.cmap,
    normalize: opts.normalize ?? "minmax",
    windowMin: opts.windowMin,
    windowMax: opts.windowMax,
    scale: opts.scale ?? 1.0,
    fmt: opts.format ?? "webp",
    thumb: opts.thumb,
    fast: opts.fast ?? true,
    quality: opts.quality ?? 75,
    inline: true,
  };

  const res = await fetchWithAuth(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal: opts.signal,
    body: JSON.stringify(body),
  });

  if (!res.ok) throw await toApiError(res, "Failed to fetch volume slice batch");

  const raw = await safeJson<any>(res);

  const items = Array.isArray(raw?.items)
    ? raw.items
      .map((item: any) => ({
        axis: (item?.axis === "y" || item?.axis === "x" ? item.axis : "z") as "z" | "y" | "x",
        index: Number(item?.index),
        contentType: item?.contentType ?? null,
        dataUrl: String(item?.dataUrl ?? ""),
        width: item?.width != null ? Number(item.width) : undefined,
        height: item?.height != null ? Number(item.height) : undefined,
      }))
      .filter((item: any) => Number.isFinite(item.index) && item.dataUrl)
    : [];

  const errors = Array.isArray(raw?.errors)
    ? raw.errors
      .map((item: any) => ({
        axis: String(item?.axis ?? ""),
        index: Number(item?.index),
        error: String(item?.error ?? ""),
      }))
      .filter((item: any) => Number.isFinite(item.index) && item.error)
    : [];

  return {
    volumeId: String(raw?.volumeId ?? volumeId),
    fmt: String(raw?.fmt ?? body.fmt),
    items,
    errors,
  };
}


export type VolumeSurfaceMethod =
  | "binning"
  | "stride"
  | "linear"
  | "fourier"
  | "none";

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

/** A map of the project used to color a surface, e.g. a local resolution map. */
export interface VolumeSurfaceColorSource {
  protocolId: string;
  outputName: string;
  volumeId: string;
}

/** An output of the project that is a map or a set of maps. */
export interface ProjectVolumeOutput {
  protocolId: string;
  protocolLabel: string;
  outputName: string;
  className: string;
}

export async function fetchProjectVolumeOutputs(projectId: Id): Promise<ProjectVolumeOutput[]> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/volume-outputs`);
  if (!res.ok) throw await toApiError(res, "The maps of the project could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.outputs) ? raw.outputs : [];
}

/** A Set aligned as projections of a map (e.g. refined particles), which can show its angular distribution. */
export interface ProjectionAlignedSet {
  protocolId: string;
  protocolLabel: string;
  outputName: string;
  className: string;
  size: number;
}

/** How many particles were seen from each direction: the centre of each region of the sphere and its count. */
export interface AngularDistribution {
  protocolId: string;
  outputName: string;
  regionCount: number;
  directions: [number, number, number][];
  counts: number[];
  particleCount: number;
  skippedCount: number;
  maxCount: number;
  emptyRegionCount: number;
}

export async function fetchProjectProjectionAlignedSets(projectId: Id): Promise<ProjectionAlignedSet[]> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/projection-aligned-sets`);
  if (!res.ok) throw await toApiError(res, "The aligned particles of the project could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.sets) ? raw.sets : [];
}

export async function fetchAngularDistribution(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  regions?: number,
): Promise<AngularDistribution> {
  const query = regions ? `?regions=${encodeURIComponent(String(regions))}` : "";
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}` +
      `/outputs/${encodeURIComponent(outputName)}/angular-distribution${query}`,
  );
  if (!res.ok) throw await toApiError(res, "The angular distribution could not be computed");
  return (await safeJson<AngularDistribution>(res)) as AngularDistribution;
}

/** An atomic model of the project (a single model output, or one model of a set). */
export interface ProjectAtomicModel {
  protocolId: string;
  protocolLabel: string;
  outputName: string;
  itemId: string | null;
  fileName: string;
}

/** An atomic model placed in the voxels (x, y, z) of a map; bonds and backbone are pairs of atom indices. */
export interface AtomicModelForMap {
  atomCount: number;
  modelCount: number;
  chains: string[];
  positions: number[];
  elements: string[];
  chainIndex: number[];
  residueNumbers: number[];
  residueNames: string[];
  atomNames: string[];
  hetero: number[];
  bFactors?: number[];
  bonds: number[];
  bondsOmitted: boolean;
  backbone: number[];
  insideFraction: number;
  samplingRate: number;
  originShifts: [number, number, number];
  originStored: boolean;
  mapDims: [number, number, number];
}

/** One atomic model of an output (a single model, or one item of a set of models). */
export interface OutputAtomicModel {
  itemId: string | null;
  fileName: string;
  hasMap: boolean;
}

/** An atomic model on its own: atoms in Å, framed by its centre and radius, and the map it is associated with. */
export type AtomicModelAlone = Omit<AtomicModelForMap, "insideFraction" | "originShifts" | "originStored" | "mapDims"> & {
  center: [number, number, number];
  radius: number;
  itemId: string | null;
  fileName: string;
  map: { protocolId: string; outputName: string } | null;
};

export async function fetchOutputAtomicModels(projectId: Id, protocolId: Id, outputName: string): Promise<OutputAtomicModel[]> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}` +
      `/outputs/${encodeURIComponent(outputName)}/atomic-models`,
  );
  if (!res.ok) throw await toApiError(res, "The atomic models could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.models) ? raw.models : [];
}

export async function fetchAtomicModelAlone(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  itemId?: string | null,
): Promise<AtomicModelAlone> {
  const query = itemId ? `?itemId=${encodeURIComponent(itemId)}` : "";
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}` +
      `/outputs/${encodeURIComponent(outputName)}/atomic-model${query}`,
  );
  if (!res.ok) throw await toApiError(res, "The atomic model could not be read");
  return (await safeJson<AtomicModelAlone>(res)) as AtomicModelAlone;
}

export async function fetchProjectAtomicModels(projectId: Id): Promise<ProjectAtomicModel[]> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/atomic-models`);
  if (!res.ok) throw await toApiError(res, "The atomic models of the project could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.models) ? raw.models : [];
}

export async function fetchAtomicModelForVolume(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  model: { protocolId: string; outputName: string; itemId?: string | null },
): Promise<AtomicModelForMap> {
  const query = new URLSearchParams({ modelProtocolId: model.protocolId, modelOutputName: model.outputName });
  if (model.itemId) query.set("modelItemId", model.itemId);
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}` +
      `/outputs/${encodeURIComponent(outputName)}/volumes/${encodeURIComponent(String(volumeId))}/atomic-model?${query}`,
  );
  if (!res.ok) throw await toApiError(res, "The atomic model could not be read");
  return (await safeJson<AtomicModelForMap>(res)) as AtomicModelForMap;
}

/** An atomic model moved by hand over a map, in the map's voxels: v' = R v + t (R row by row). */
export interface AtomicModelMove {
  rotation: number[];
  translation: [number, number, number];
  // Chains moved on their own (by chain name), instead of the move above
  chains?: { chain: string; rotation: number[]; translation: [number, number, number] }[];
  // Moves of parts made after, in order: the whole model (no chain), a chain, residues first-last of a chain,
  // or the side of a chain after or before a hinge residue
  steps?: {
    chain?: string;
    first?: number;
    last?: number;
    hinge?: number;
    side?: "after" | "before";
    rotation: number[];
    translation: [number, number, number];
  }[];
}

/** The rigid move (map voxels) that fits a part of an atomic model into the map, from where it was placed. */
export interface AtomicModelMapFit {
  rotation: number[];
  translation: [number, number, number];
  before: { density: number; inside: number | null };
  after: { density: number; inside: number | null };
  atoms: number;
  turnOnly: boolean;
  angle: number;
  shift: number;
  shiftAngstrom: number;
}

export type AtomicModelPartRef = { chain?: string; first?: number; last?: number; hinge?: number; side?: "after" | "before" };

/** Fits a part of an atomic model into the map from where it was placed by hand (after the steps); nothing is saved. */
export async function fitAtomicModelToMap(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  model: { protocolId: string; outputName: string; itemId?: string | null },
  steps: NonNullable<AtomicModelMove["steps"]>,
  part: AtomicModelPartRef,
  level: number | null,
): Promise<AtomicModelMapFit> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}` +
      `/outputs/${encodeURIComponent(outputName)}/volumes/${encodeURIComponent(String(volumeId))}/atomic-model/fit-to-map`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelProtocolId: model.protocolId,
        modelOutputName: model.outputName,
        modelItemId: model.itemId || null,
        steps,
        ...part,
        level: level != null && Number.isFinite(level) ? level : null,
      }),
    },
  );
  if (!res.ok) throw await toApiError(res, "The model could not be fitted into the map");
  return (await safeJson<AtomicModelMapFit>(res)) as AtomicModelMapFit;
}

/** Saves an atomic model moved by hand over a map as a new model of the project (a new run). */
export async function saveAtomicModelFit(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  model: { protocolId: string; outputName: string; itemId?: string | null },
  move: AtomicModelMove,
  name: string,
): Promise<{ protocolId: string; label: string }> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}` +
      `/outputs/${encodeURIComponent(outputName)}/volumes/${encodeURIComponent(String(volumeId))}/atomic-model/fit`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        modelProtocolId: model.protocolId,
        modelOutputName: model.outputName,
        modelItemId: model.itemId || null,
        rotation: move.rotation,
        translation: move.translation,
        chains: move.chains ?? [],
        steps: move.steps ?? [],
        name,
      }),
    },
  );
  if (!res.ok) throw await toApiError(res, "The fitted model could not be saved");
  return (await safeJson<{ protocolId: string; label: string }>(res)) as { protocolId: string; label: string };
}

export async function getVolumeSurfaceMesh(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  opts: {
    level?: number | null;
    maxDim?: number;
    method?: VolumeSurfaceMethod;
    maxTriangles?: number;
    minComponentTriangles?: number;
    smoothingIterations?: number;
    colorBy?: VolumeSurfaceColorSource;
    signal?: AbortSignal;
  } = {},
): Promise<VolumeSurfaceMesh> {
  const enc = encodeURIComponent;

  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/surface`;

  const params = new URLSearchParams();

  if (opts.level != null && Number.isFinite(opts.level)) {
    params.set("level", String(opts.level));
  }

  if (opts.maxDim != null) {
    params.set("maxDim", String(opts.maxDim));
  }

  if (opts.method) {
    params.set("method", opts.method);
  }

  if (opts.maxTriangles != null) {
    params.set("maxTriangles", String(opts.maxTriangles));
  }

  if (opts.minComponentTriangles != null) {
    params.set(
      "minComponentTriangles",
      String(opts.minComponentTriangles),
    );
  }

  if (opts.smoothingIterations != null) {
    params.set(
      "smoothingIterations",
      String(opts.smoothingIterations),
    );
  }

  if (opts.colorBy) {
    params.set("colorProtocolId", String(opts.colorBy.protocolId));
    params.set("colorOutputName", opts.colorBy.outputName);
    params.set("colorVolumeId", String(opts.colorBy.volumeId));
  }

  params.set("format", "binary");

  const url = `${base}?${params.toString()}`;

  // Opt into browser HTTP caching: the backend now caches + ETags the
  // mesh, so a revisit to the same volume/params can revalidate instead
  // of recomputing and re-transferring the whole (possibly large) mesh.
  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "default",
    signal: opts.signal,
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch volume surface mesh");
  }

  if ((res.headers.get("content-type") ?? "").includes("json")) {
    return safeJson<VolumeSurfaceMesh>(res);
  }
  return parseVolumeSurfaceMeshBinary(await res.arrayBuffer());
}

const SURFACE_MESH_MAGIC = "SMSH";
const SURFACE_MESH_ARRAY_TYPES: Record<string, (buffer: ArrayBuffer, offset: number, length: number) => ArrayLike<number>> = {
  float32: (buffer, offset, length) => new Float32Array(buffer, offset, length),
  uint32: (buffer, offset, length) => new Uint32Array(buffer, offset, length),
};

// The binary mesh of the API: "SMSH", the header length (uint32 LE), a JSON
// header and the arrays it lists, each starting at a multiple of 4 bytes.
export function parseVolumeSurfaceMeshBinary(buffer: ArrayBuffer): VolumeSurfaceMesh {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== SURFACE_MESH_MAGIC) {
    throw new Error("Invalid surface mesh payload.");
  }
  const headerLength = new DataView(buffer).getUint32(4, true);
  const { arrays, ...header } = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength))) as {
    arrays: Array<{ name: string; type: string; length: number }>;
  } & Record<string, unknown>;

  const mesh: Record<string, unknown> = { ...header };
  let offset = 8 + headerLength;
  for (const { name, type, length } of arrays) {
    const view = SURFACE_MESH_ARRAY_TYPES[type];
    if (!view || offset + length * 4 > buffer.byteLength) {
      throw new Error("Invalid surface mesh payload.");
    }
    mesh[name] = view(buffer, offset, length);
    offset += length * 4;
  }
  return mesh as unknown as VolumeSurfaceMesh;
}

const VOLUME_DATA3D_HEADER_BYTES = 28;

function parseVolumeData3dBinary(buffer: ArrayBuffer): VolumeData3d {
  if (buffer.byteLength < VOLUME_DATA3D_HEADER_BYTES) {
    throw new Error("Invalid 3D volume payload.");
  }

  const view = new DataView(buffer);

  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );

  if (magic !== "SCV3") {
    throw new Error("Invalid 3D volume payload signature.");
  }

  const version = view.getUint32(4, true);
  if (version !== 1) {
    throw new Error(`Unsupported 3D volume payload version: ${version}`);
  }

  const x = view.getUint32(8, true);
  const y = view.getUint32(12, true);
  const z = view.getUint32(16, true);
  const min = view.getFloat32(20, true);
  const max = view.getFloat32(24, true);

  const voxelCount = x * y * z;
  const expectedBytes =
    VOLUME_DATA3D_HEADER_BYTES + voxelCount * Float32Array.BYTES_PER_ELEMENT;

  if (buffer.byteLength < expectedBytes) {
    throw new Error("Incomplete 3D volume payload.");
  }

  return {
    dims: [x, y, z],
    order: "zyx",
    values: new Float32Array(
      buffer,
      VOLUME_DATA3D_HEADER_BYTES,
      voxelCount,
    ),
    min,
    max,
  };
}

export async function getVolumeData3d(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  volumeId: Id,
  opts: {
    maxDim?: number;
    method?: "binning" | "stride" | "none";
    signal?: AbortSignal;
  } = {},
): Promise<VolumeData3d> {
  const enc = encodeURIComponent;

  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/volumes/${enc(String(volumeId))}/data3d`;

  const params = new URLSearchParams();

  if (opts.maxDim != null) params.set("maxDim", String(opts.maxDim));
  if (opts.method) params.set("method", opts.method);

  params.set("binary", "true");

  // Opt into browser HTTP caching: the backend now ETags this binary
  // payload (which can be tens of MB), so a revisit can revalidate
  // instead of re-transferring it in full.
  const res = await fetchWithAuth(
    `${base}?${params.toString()}`,
    {
      method: "GET",
      cache: "default",
      signal: opts.signal,
    },
  );

  if (!res.ok) {
    throw await toApiError(res, "Failed to load 3D volume data");
  }

  return parseVolumeData3dBinary(
    await res.arrayBuffer(),
  );
}

/* ======================= Analyze Results: Coordinates3D ======================= */

export interface Coords3dTomogram {
  id: Id;
  name?: string;
  label?: string;
  tomoId?: Id;
  dims?: [number, number, number];
  voxelSize?: [number, number, number];
  nCoords?: number;
  n?: number;
  count?: number;
}

export interface Coords3dPoint {
  id?: number | string;
  x: number;
  y: number;
  z: number;
  classId?: number | string;
  score?: number;
  [k: string]: any;
}

export interface Coords3dForTomogram {
  tomoId: Id;
  tomogramLabel?: string;
  n?: number;
  coords: Coords3dPoint[];
}

export async function listCoords3dTomograms(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<Coords3dTomogram[]> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/coords3d/tomograms`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) {
    throw await toApiError(res, "Failed to list coords3d tomograms");
  }

  const data = await safeJson<any>(res);

  if (!Array.isArray(data)) {
    return [];
  }

  return data as Coords3dTomogram[];
}

export async function fetchCoords3dForTomogram(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tomoId: Id,
): Promise<Coords3dForTomogram> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/coords3d/tomograms/${enc(String(tomoId))}`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch coords3d for tomogram");
  }

  const payload = await safeJson<any>(res);

  const isArray = Array.isArray(payload);
  const rawPoints: any[] =
    (isArray ? payload : payload?.coords) ||
    payload?.points ||
    [];

  const coords: Coords3dPoint[] = rawPoints.map((p: any, idx: number) => ({
    id: p.id ?? idx,
    x: p.x ?? p.X,
    y: p.y ?? p.Y,
    z: p.z ?? p.Z,
    matrix: p.matrix ?? [],
    classId: p.classId ?? p.class ?? p.class_id,
    score:
      typeof p.score === "number" && Number.isFinite(p.score)
        ? p.score
        : typeof p.weight === "number" && Number.isFinite(p.weight)
          ? p.weight
          : typeof p.prob === "number" && Number.isFinite(p.prob)
            ? p.prob
            : undefined,
    ...p,
  }));

  const baseTomoId =
    (!isArray && (payload.tomoId ?? payload.tomogramId ?? payload.id)) ??
    tomoId;

  return {
    tomoId: baseTomoId,
    tomogramLabel:
      !isArray &&
      (payload.tomogramLabel ??
        payload.label ??
        payload.name ??
        String(baseTomoId)),
    n: !isArray && typeof payload.n === "number" ? payload.n : coords.length,
    coords,
  };
}

export async function fetchCoords3dTomogramVolume(
  projectId: Id,
  protocolId: Id,
  coordsOutputName: string,
  tomoId: Id,
  opts: { maxVoxels?: number; signal?: AbortSignal } = {},
): Promise<TomogramVolumeStack> {
  const enc = encodeURIComponent;
  const query = opts.maxVoxels != null ? `?maxVoxels=${opts.maxVoxels}` : "";
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    coordsOutputName,
  )}/coords3d/tomograms/${enc(String(tomoId))}/volume${query}`;

  const res = await fetchWithAuth(url, { method: "GET", cache: "no-store", signal: opts.signal });
  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch the tomogram");
  }
  return parseTomogramVolumeStack(await res.arrayBuffer());
}

// "TVOL", the header length (uint32 LE), a JSON header, then the 8-bit voxels.
export function parseTomogramVolumeStack(buffer: ArrayBuffer): TomogramVolumeStack {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== "TVOL") {
    throw new Error("Invalid tomogram volume.");
  }
  const headerLength = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength))) as Record<string, any>;
  const size = Number(header.width) * Number(header.height) * Number(header.depth);
  const offset = 8 + headerLength;
  if (!(size > 0) || offset + size > buffer.byteLength) {
    throw new Error("Invalid tomogram volume.");
  }
  const binning = Array.isArray(header.binning) ? header.binning.map(Number) : [1, 1, 1];
  return {
    ...(header as Omit<TomogramVolumeStack, "data" | "binning">),
    binning: [binning[0] || 1, binning[1] || 1, binning[2] || 1],
    data: new Uint8Array(buffer, offset, size),
  };
}

export async function fetchCoords3dTomogramSliceObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tomoId: Id,
  sliceIndex: number,
  opts: {
    axis?: "z" | "y" | "x";
    cmap?: string;
    normalize?: "minmax" | "zscore" | "none";
    scale?: number;
    format?: "png" | "webp" | "jpeg";
    thumb?: number;
    fast?: boolean;
    quality?: number;
    signal?: AbortSignal;
  } = {},
): Promise<{ url: string; meta: any; revoke: () => void }> {
  const enc = encodeURIComponent;

  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/coords3d/tomograms/${enc(String(tomoId))}/slice`;

  const qp: string[] = [`index=${sliceIndex}`];
  if (opts.axis) qp.push(`axis=${opts.axis}`);
  if (opts.cmap) qp.push(`cmap=${enc(opts.cmap)}`);
  if (opts.normalize) qp.push(`normalize=${opts.normalize}`);
  if (typeof opts.scale === "number") qp.push(`scale=${opts.scale}`);
  if (opts.format) qp.push(`format=${opts.format}`);
  if (typeof opts.thumb === "number") qp.push(`thumb=${opts.thumb}`);
  if (typeof opts.fast === "boolean") qp.push(`fast=${opts.fast ? "1" : "0"}`);
  if (typeof opts.quality === "number") qp.push(`quality=${opts.quality}`);

  const url = `${base}?${qp.join("&")}`;

  // Opt into browser HTTP caching (fetchWithAuth defaults to no-store):
  // the backend now ETags this response, so a revisit can revalidate
  // instead of always doing a full round trip.
  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "default",
    signal: opts.signal,
  });
  if (!res.ok) {
    throw await toApiError(res, "Failed to render coords3D tomogram slice");
  }

  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);

  const meta = {
    mime: res.headers.get("X-Preview-Mime") || res.headers.get("Content-Type"),
    width: Number(res.headers.get("X-Preview-Width") || "") || undefined,
    height: Number(res.headers.get("X-Preview-Height") || "") || undefined,
    depth: Number(res.headers.get("X-Preview-Depth") || "") || undefined,
    cmap: res.headers.get("X-Preview-Colormap") || undefined,
    format: res.headers.get("X-Preview-Format") || undefined,
    voxelSize: res
      .headers
      .get("X-Preview-VoxelSize")
      ?.split(",")
      .map((v) => Number(v.trim())),
    note: res.headers.get("X-Preview-Note") || undefined,
  };

  const revoke = () => URL.revokeObjectURL(objUrl);

  return { url: objUrl, meta, revoke };
}

export async function fetchCoords3dTomogramGallery(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tomoId: Id,
  payload: Coordinates3dGalleryRequest,
  opts: AuthenticatedRequestOptions = {},
): Promise<Coordinates3dGalleryResult> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}/coords3d/tomograms/${enc(String(tomoId))}/gallery`;

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal: opts.signal,
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to render Coordinates3D particle gallery");
  }

  return await safeJson<Coordinates3dGalleryResult>(res);
}

export async function createCoords3dOutputFromPoints(
  projectId: Id,
  protocolId: Id,
  coordsOutputName: string,
  payload: any,
  opts: CreateCoords3dOutputFromPointsOptions = {},
): Promise<CreateCoords3dOutputFromPointsResult> {
  // createCoords3dOutputFromPoints
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(coordsOutputName,)}/coords3d/new-output`;

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload ?? {}),
    signal: opts.signal,
  });

  // Allow 204 to mean "ok"
  if (res.status === 204) {
    return {
      success: true,
      outputName: String(payload?.newOutputName ?? "").trim() || "new-output",
    };
  }

  if (!res.ok) {
    throw await toApiError(res, "Failed to create coords3d output from points");
  }

  const raw = await safeJson<any>(res);

  const success =
    raw && typeof raw === "object" && typeof raw.success === "boolean" ? raw.success : true;

  const outputName =
    raw && typeof raw === "object" && raw.outputName != null
      ? String(raw.outputName)
      : String(payload?.newOutputName ?? "").trim();

  const message =
    raw && typeof raw === "object" && typeof raw.message === "string" ? raw.message : undefined;

  return { success, outputName, message, data: raw };
}


/* ======================= Analyze Results: Metadata tables ======================= */

// Metadata tables list
export interface MetadataTableInfo {
  name: string;
  alias: string;
  rowCount: number;
  hasColumnId: boolean;
}

// Columns schema
export type MetadataRendererType =
  | "int"
  | "float"
  | "bool"
  | "matrix"
  | "image"
  | "str";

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
  action: string;
  subsetName?: string;
  ids: Array<number | string>;
};

export type MetadataTableActionResult = {
  success: boolean;
  message?: string;
  data?: unknown;
};

function normalizeMetadataTableActionResult(raw: unknown): MetadataTableActionResult {
  // normalizeMetadataTableActionResult
  if (raw && typeof raw === "object") {
    const success =
      typeof (raw as any).success === "boolean" ? (raw as any).success : true;

    const message =
      typeof (raw as any).message === "string" ? (raw as any).message : undefined;

    return { success, message, data: raw };
  }

  // Empty response or non-object payload
  return { success: true, data: raw };
}

// Cells and rows
export type MetadataCell =
  | number
  | string
  | boolean
  | {
    kind: "image";
    path: string;
  }
  | {
    kind: "matrix";
    value: any;
  };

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

export async function fetchOutputMetadataTables(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<MetadataTableInfo[]> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables`;
  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok)
    throw await toApiError(res, "Failed to fetch metadata tables");
  return safeJson<MetadataTableInfo[]>(res);
}

export async function fetchMetadataTableSchema(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
): Promise<MetadataTableSchema> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/schema`;
  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok)
    throw await toApiError(res, "Failed to fetch metadata schema");
  return safeJson<MetadataTableSchema>(res);
}


/** A selection by row index as the metadata viewer keeps it: the ranges selected, or (all) every row but them. */
export type MetadataIndexSelection = {
  baseMode: "none" | "all";
  ranges: Array<{ start: number; end: number }>;
  sortBy?: string | null;
  asc?: boolean;
};

export type MetadataSelectionIds = { ids: number[]; count: number; totalRows: number };

/** The row ids of a selection by index, resolved by the API in one request (null when it cannot: older API). */
export async function resolveMetadataSelectionIds(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  selection: MetadataIndexSelection,
  signal?: AbortSignal,
): Promise<MetadataSelectionIds | null> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/selection-ids`;
  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      baseMode: selection.baseMode,
      ranges: selection.ranges.map((range) => ({ start: range.start, end: range.end })),
      sortBy: selection.sortBy || null,
      asc: selection.asc ?? true,
    }),
    signal,
  });
  if (res.status === 404 || res.status === 405) return null;
  if (!res.ok) {
    throw await toApiError(res, "Failed to resolve the selected rows");
  }
  return safeJson<MetadataSelectionIds>(res);
}

export async function runMetadataTableAction(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  payload: MetadataTableActionPayload,
): Promise<MetadataTableActionResult> {
  // runMetadataTableAction
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/actions`;

  const body = {
    action: String(payload?.action ?? "").trim(),
    subsetName: (payload?.subsetName ?? "").trim() || undefined,
    ids: Array.isArray(payload?.ids) ? payload.ids : [],
  };

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  // Allow 204 to mean "ok"
  if (res.status === 204) {
    return { success: true };
  }

  if (!res.ok) {
    throw await toApiError(res, "Failed to run metadata table action");
  }

  const raw = await safeJson<any>(res);
  return normalizeMetadataTableActionResult(raw);
}

export async function fetchMetadataTablePage(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  opts: {
    page?: number;
    pageSize?: number;
    sortBy?: string;
    asc?: boolean;
    selectionOnly?: boolean;
  } = {},
): Promise<MetadataPage> {
  const {
    page = 1,
    pageSize = 100,
    sortBy = "id",
    asc = true,
    selectionOnly = false,
  } = opts;

  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  params.set("sortBy", sortBy);
  params.set("asc", String(asc));
  params.set("selectionOnly", String(selectionOnly));

  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/page`;
  const url = `${base}?${params.toString()}`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok)
    throw await toApiError(res, "Failed to fetch metadata page");
  return safeJson<MetadataPage>(res);
}

// Export CSV/XLSX: returns a Blob so the caller can trigger download
export async function exportMetadataTable(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  opts: {
    format?: "csv" | "xlsx";
    selectionOnly?: boolean;
    ids?: number[];
  } = {},
): Promise<Blob> {
  const { format = "csv", selectionOnly = false, ids } = opts;

  const params = new URLSearchParams();
  params.set("format", format);
  params.set("selectionOnly", String(selectionOnly));
  if (ids && ids.length > 0) {
    params.set("ids", ids.join(","));
  }

  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/export`;
  const url = `${base}?${params.toString()}`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok)
    throw await toApiError(res, "Failed to export metadata table");
  return res.blob();
}

export async function fetchMetadataImageCellObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  rowIndex: number | string,
  columnName: string,
  opts: {
    rowId?: number | string;
    sortBy?: string;
    asc?: boolean;
    size?: number;
    applyTransform?: boolean;
    inline?: boolean;
    format?: string;
    contrastMode?: MetadataContrastMode;
    version?: string;
    signal?: AbortSignal;
  } = {},
): Promise<{ url: string; revoke: () => void }> {
  const {
    size = 256,
    applyTransform = false,
    inline = true,
    format = "png",
    signal,
    contrastMode,
    rowId,
    sortBy,
    asc,
    version,
  } = opts;

  const baseUrl = getMetadataImageCellUrl(
    Number(projectId),
    Number(protocolId),
    outputName,
    tableName,
    rowIndex,
    columnName,
    { size, applyTransform, inline, format, rowId, sortBy, asc, contrastMode, version },
  );

  // Opt into browser HTTP caching (fetchWithAuth defaults to no-store):
  // the backend now caches + ETags this render, so a revisit (scrolled
  // back into view, remount, etc.) can revalidate instead of always doing
  // a full round trip and re-render.
  const res = await fetchWithAuth(baseUrl, {
    method: "GET",
    cache: "default",
    signal,
  });
  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch metadata image cell");
  }

  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const revoke = () => URL.revokeObjectURL(objUrl);
  return { url: objUrl, revoke };
}

/** The server's contrast mode and 3D view for a metadata contrast mode. */
function metadataContrastParams(mode?: MetadataContrastMode): { contrastMode?: string; volumeView?: string } {
  if (!mode) return {};
  if (mode === "original") return { contrastMode: "original" };
  if (mode.startsWith("volume-")) return { contrastMode: "volume", volumeView: mode.slice("volume-".length) };
  const view = mode === "enhanced-projection" ? "projection" : mode === "enhanced-slice" ? "slice" : "surface";
  return { contrastMode: "enhanced", volumeView: view };
}

// Builds the URL for an image cell (used directly as <img src="...">)
export function getMetadataImageCellUrl(
  projectId: number,
  protocolId: number,
  outputName: string,
  tableName: string,
  rowIndex: number | string,
  columnName: string,
  opts: {
    rowId?: number | string;
    sortBy?: string;
    asc?: boolean;
    size?: number;
    applyTransform?: boolean;
    inline?: boolean;
    format?: string;
    contrastMode?: MetadataContrastMode;
    version?: string;
  } = {},
): string {
  const { size = 256, applyTransform = false, inline = true, format = "png" } =
    opts;

  const params = new URLSearchParams();
  // 0-based index in the current table order
  params.set("rowIndex", String(rowIndex));
  if (opts.rowId != null) params.set("rowId", String(opts.rowId));
  if (opts.sortBy) params.set("sortBy", opts.sortBy);
  if (opts.asc != null) params.set("asc", String(opts.asc));
  params.set("column", columnName);
  params.set("size", String(size));
  params.set("applyTransform", String(applyTransform));
  params.set("inline", String(inline));
  params.set("fmt", format);
  const contrast = metadataContrastParams(opts.contrastMode);
  if (contrast.contrastMode) params.set("contrastMode", contrast.contrastMode);
  if (contrast.volumeView) params.set("volumeView", contrast.volumeView);
  if (opts.version) params.set("version", opts.version);

  return `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${encodeURIComponent(outputName)}/metadata/tables/${encodeURIComponent(
    tableName,
  )}/image?${params.toString()}`;
}

export async function fetchMetadataImageCellsBatch(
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
  },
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
}> {
  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/image/batch`;

  const body = {
    items: Array.isArray(opts.items)
      ? opts.items.map((item) => ({
        rowId: item.rowId,
        rowIndex: item.rowIndex,
        columnName: item.columnName,
      }))
      : [],
    size: opts.size ?? 256,
    applyTransform: opts.applyTransform ?? false,
    inline: opts.inline ?? true,
    fmt: opts.format ?? "png",
    ...metadataContrastParams(opts.contrastMode ?? "original"),
    sortBy: opts.sortBy ?? "id",
    asc: opts.asc ?? true,
  };

  const res = await fetchWithAuth(base, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal: opts.signal,
    body: JSON.stringify(body),
  });

  if (!res.ok) throw await toApiError(res, "Failed to fetch metadata image cell batch");

  const raw = await safeJson<any>(res);

  const items = Array.isArray(raw?.items)
    ? raw.items
      .map((item: any) => ({
        rowId: item?.rowId ?? null,
        rowIndex: item?.rowIndex != null ? Number(item.rowIndex) : null,
        columnName: String(item?.columnName ?? ""),
        contentType: item?.contentType ?? null,
        dataUrl: String(item?.dataUrl ?? ""),
      }))
      .filter((item: any) => item.columnName && item.dataUrl)
    : [];

  const errors = Array.isArray(raw?.errors)
    ? raw.errors
      .map((item: any) => ({
        rowId: item?.rowId ?? null,
        rowIndex: item?.rowIndex != null ? Number(item.rowIndex) : null,
        columnName: String(item?.columnName ?? ""),
        error: String(item?.error ?? ""),
      }))
      .filter((item: any) => item.columnName && item.error)
    : [];

  return {
    tableName: String(raw?.tableName ?? tableName),
    fmt: String(raw?.fmt ?? body.fmt),
    items,
    errors,
  };
}

export interface MetadataWindow {
  offset?: number;
  limit?: number;
  totalRows?: number;
  rows: MetadataRow[];
}

export async function fetchMetadataTableWindow(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  opts: {
    signal?: AbortSignal;
    offset?: number;
    limit?: number;
    selectionOnly?: boolean;

    // addSortParams
    sortBy?: string;
    asc?: boolean;
  } = {},
): Promise<MetadataWindow> {
  const {
    offset = 0,
    limit = 100,
    selectionOnly = false,
    sortBy,
    asc,
  } = opts;

  const params = new URLSearchParams();
  params.set("offset", String(offset));
  params.set("limit", String(limit));
  params.set("selectionOnly", String(selectionOnly));

  if (typeof sortBy === "string" && sortBy.trim()) {
    params.set("sortBy", sortBy.trim());
  }
  if (typeof asc === "boolean") {
    params.set("asc", String(asc));
  }

  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/metadata/tables/${enc(tableName)}/rows`;
  const url = `${base}?${params.toString()}`;

  const res = await fetchWithAuth(url, { method: "GET", signal: opts.signal });
  if (!res.ok)
    throw await toApiError(res, "Failed to fetch metadata rows window");

  const data = await safeJson<any>(res);

  if (Array.isArray(data)) {
    return { offset, limit, rows: data as MetadataRow[] };
  }

  if (data && Array.isArray(data.rows)) {
    return {
      offset: typeof data.offset === "number" ? data.offset : offset,
      limit: typeof data.limit === "number" ? data.limit : limit,
      totalRows: typeof data.totalRows === "number" ? data.totalRows : undefined,
      rows: data.rows as MetadataRow[],
    };
  }

  throw new Error("Unexpected response format for metadata rows window");
}


export interface MetadataRowPosition {
  rowId: number;
  index: number;
}

export async function fetchMetadataRowPosition(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tableName: string,
  rowId: number,
  opts: {
    sortBy?: string;
    asc?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<MetadataRowPosition> {
  const params = new URLSearchParams();

  params.set("rowId", String(rowId));

  if (
    typeof opts.sortBy === "string" &&
    opts.sortBy.trim()
  ) {
    params.set("sortBy", opts.sortBy.trim());
  }

  if (typeof opts.asc === "boolean") {
    params.set("asc", String(opts.asc));
  }

  const enc = encodeURIComponent;

  const base =
    `${BASE_URL}/projects/${projectId}` +
    `/protocols/${protocolId}` +
    `/outputs/${enc(outputName)}` +
    `/metadata/tables/${enc(tableName)}` +
    `/row-position`;

  const url = `${base}?${params.toString()}`;

  const res = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
  });

  if (!res.ok) {
    throw await toApiError(
      res,
      "Failed to resolve metadata row position",
    );
  }

  const data = await safeJson<any>(res);

  if (
    !data ||
    !Number.isSafeInteger(data.rowId) ||
    !Number.isInteger(data.index) ||
    data.index < 0
  ) {
    throw new Error(
      "Unexpected response format for metadata row position",
    );
  }

  return {
    rowId: data.rowId,
    index: data.index,
  };
}


/* ======================= Analyze Results: Tilt series ======================= */

export interface TiltSeriesListItem {
  id: Id;
  name?: string;
  label?: string;
  /** Optional number of tilt images in this series. */
  nTilts?: number;
  /** Legacy aliases from backend: n or count. */
  n?: number;
  count?: number;
  /** Optional image dimensions [width, height] in pixels. */
  dims?: [number, number];
  /** Optional pixel size (for example Å/px). */
  pixelSize?: number;
}


export async function listOutputTiltSeries(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<TiltSeriesListItem[]> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/tiltseries`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) {
    throw await toApiError(res, "Failed to list output tilt series");
  }

  const data = await safeJson<any>(res);
  if (!Array.isArray(data)) {
    return [];
  }

  return data as TiltSeriesListItem[];
}


export async function fetchTiltSeriesViewImageObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tiltSeriesId: Id,
  viewIndex: number,
  opts: FetchImageSliceOptions = {},
): Promise<ObjectUrlResult> {
  const {
    size = 512,
    format = "png",
    applyTransform = false,
    signal,
  } = opts;

  const enc = encodeURIComponent;
  const base = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/tiltseries/${enc(String(tiltSeriesId))}/tilt`;

  const params = new URLSearchParams();
  params.set("index", String(viewIndex));
  params.set("size", String(size));
  params.set("fmt", format);
  params.set("applyTransform", String(applyTransform));

  const url = `${base}?${params.toString()}`;

  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    throw await toApiError(res, "Failed to render tilt-series image");
  }

  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const revoke = () => URL.revokeObjectURL(objUrl);

  return { url: objUrl, revoke };
}

export async function fetchTiltSeriesStack(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tiltSeriesId: Id,
  opts: TiltSeriesStackOptions = {},
): Promise<TiltSeriesStack> {
  const enc = encodeURIComponent;
  const params = new URLSearchParams();
  if (opts.indices?.length) params.set("indices", opts.indices.join(","));
  if (opts.maxDim != null) params.set("maxDim", String(opts.maxDim));
  const query = params.toString();

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/tiltseries/${enc(String(tiltSeriesId))}/stack${query ? `?${query}` : ""}`;

  const res = await fetchWithAuth(url, { method: "GET", cache: "no-store", signal: opts.signal });
  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch the tilt series images");
  }
  return parseTiltSeriesStack(await res.arrayBuffer());
}

// The stack of the API: "TSST", the header length (uint32 LE), a JSON header
// listing the frames, then the 8-bit image of every frame without an error.
export function parseTiltSeriesStack(buffer: ArrayBuffer): TiltSeriesStack {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== "TSST") {
    throw new Error("Invalid tilt series stack.");
  }
  const headerLength = new DataView(buffer).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headerLength))) as Record<string, any>;
  let offset = 8 + headerLength;
  const frames: TiltStackFrame[] = (Array.isArray(header.frames) ? header.frames : []).map((frame: any) => {
    if (frame.error != null) return { ...frame, index: Number(frame.index) };
    const size = Number(frame.width) * Number(frame.height);
    if (!(size > 0) || offset + size > buffer.byteLength) {
      throw new Error("Invalid tilt series stack.");
    }
    const data = new Uint8Array(buffer, offset, size);
    offset += size;
    return { ...frame, index: Number(frame.index), data };
  });
  return {
    tiltSeriesId: String(header.tiltSeriesId ?? ""),
    maxDim: Number(header.maxDim) || 0,
    flipVertically: header.flipVertically !== false,
    frames,
  };
}

export async function fetchTiltSeriesViewImagesBatch(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tiltSeriesId: Id,
  opts: TiltSeriesBatchPreviewOptions,
): Promise<TiltSeriesBatchPreviewResult> {
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/tiltseries/${enc(String(tiltSeriesId))}/tilt/batch`;

  const body = {
    indices: Array.isArray(opts.indices) ? opts.indices : [],
    size: opts.size ?? 512,
    fmt: opts.format ?? "webp",
    applyTransform: opts.applyTransform ?? true,
    inline: true,
  };

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    signal: opts.signal,
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch tilt series preview batch");
  }

  const raw = await safeJson<any>(res);

  const items = Array.isArray(raw?.items)
    ? raw.items
      .map((item: any) => ({
        index: Number(item?.index),
        contentType: item?.contentType ?? item?.content_type ?? null,
        dataUrl: String(item?.dataUrl ?? item?.data_url ?? ""),
        cache: item?.cache ?? null,
      }))
      .filter((item: any) => Number.isFinite(item.index) && item.dataUrl)
    : [];

  const errors = Array.isArray(raw?.errors)
    ? raw.errors
      .map((item: any) => ({
        index: Number(item?.index),
        error: String(item?.error ?? ""),
      }))
      .filter((item: any) => Number.isFinite(item.index) && item.error)
    : [];

  return {
    tiltSeriesId: String(raw?.tiltSeriesId ?? raw?.tilt_series_id ?? tiltSeriesId),
    size: Number(raw?.size ?? body.size),
    fmt: String(raw?.fmt ?? body.fmt),
    applyTransform: Boolean(raw?.applyTransform ?? raw?.apply_transform ?? body.applyTransform),
    items,
    errors,
  };
}

export async function fetchTiltSeriesFrames(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  tiltSeriesId: Id,
): Promise<any> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/tiltseries/${enc(String(tiltSeriesId))}/frames`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch tilt-series frames");
  }

  return safeJson<any>(res);
}


/**
 * Create a new tilt-series set based on the current exclusions.
 * Backend will interpret `exclusions` and `restack` to build the new output.
 */
export async function createNewSetOfTiltSeries(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  exclusions: TiltExclusionsPayload,
  restack: boolean,
): Promise<any> {
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/tiltseries/new-set`;

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ exclusions, restack }),
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to create new set of tilt series");
  }

  return safeJson<any>(res);
}


/* ======================= Analyze Results: CTF (SetOfCTF) ======================= */

export async function listOutputCTFs(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<CtfModelListResult> {
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/ctf`;

  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "no-store",
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to list output CTFs");
  }

  const raw = await safeJson<any>(res);
  const ctfs = Array.isArray(raw?.ctfs) ? raw.ctfs : [];

  return {
    ctfs,
    total: Number.isFinite(Number(raw?.total))
      ? Number(raw.total)
      : ctfs.length,
  };
}

async function fetchCTFImageObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  ctfId: Id,
  imageKind: "psd" | "micrograph",
  opts: CtfImagePreviewOptions = {},
): Promise<ObjectUrlResult> {
  const enc = encodeURIComponent;
  const params = new URLSearchParams();

  params.set("size", String(opts.size ?? 1024));
  params.set("format", opts.format ?? "png");
  params.set("quality", String(opts.quality ?? 80));
  params.set("inline", "true");

  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}` +
    `/ctf/${enc(String(ctfId))}/${imageKind}?${params.toString()}`;

  // The server ETags these images (by file version): a row shown again revalidates instead of rendering again
  const res = await fetchWithAuth(url, {
    method: "GET",
    cache: "default",
    signal: opts.signal,
  });

  if (!res.ok) {
    throw await toApiError(
      res,
      imageKind === "psd"
        ? "Failed to render CTF PSD"
        : "Failed to render CTF micrograph",
    );
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);

  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
  };
}

export function fetchCTFPsdImageObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  ctfId: Id,
  opts: CtfImagePreviewOptions = {},
): Promise<ObjectUrlResult> {
  return fetchCTFImageObjectUrl(
    projectId,
    protocolId,
    outputName,
    ctfId,
    "psd",
    opts,
  );
}

export function fetchCTFMicrographImageObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  ctfId: Id,
  opts: CtfImagePreviewOptions = {},
): Promise<ObjectUrlResult> {
  return fetchCTFImageObjectUrl(
    projectId,
    protocolId,
    outputName,
    ctfId,
    "micrograph",
    opts,
  );
}

/* ======================= Analyze Results: CTF tomography (SetOfCTFTomoSeries) ======================= */

/**
 * List CTF tomo series for a SetOfCTFTomoSeries output.
 * If backend returns a dataset { series, rows }, this helper extracts only `series`.
 */
export async function listOutputCTFTomoSeries(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<any[]> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/ctftomo`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) {
    throw await toApiError(res, "Failed to list output CTF tomo series");
  }

  const data = await safeJson<any>(res);

  // Backend already returns a plain list
  if (Array.isArray(data)) {
    return data;
  }

  // Backend returns a dataset { series, rows }
  if (data && Array.isArray((data as any).series)) {
    return (data as any).series;
  }

  return [];
}

/**
 * Fetch all CTF estimation views for a given CTF tomo series.
 * Shape is defined by the backend; the viewer will normalize it.
 */
export async function fetchCTFTomoSeriesViews(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  ctfSeriesId: Id,
): Promise<any> {
  const enc = encodeURIComponent;
  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/ctftomo/${enc(String(ctfSeriesId))}/views`;

  const res = await fetchWithAuth(url, { method: "GET" });
  if (!res.ok) {
    throw await toApiError(res, "Failed to fetch CTF tomo views");
  }

  return safeJson<any>(res);
}

/**
 * Create a new SetOfCTFTomoSeries based on current exclusions.
 * Uses the same exclusions payload shape as SetOfTiltSeries.
 */
export async function createNewSetOfCTFTomoSeries(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  exclusions: CTFTomoExclusionsPayload,
): Promise<any> {
  const enc = encodeURIComponent;

  const url = `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(
    outputName,
  )}/ctftomo/new-set`;

  const res = await fetchWithAuth(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ exclusions }),
  });

  if (!res.ok) {
    throw await toApiError(res, "Failed to create new set of CTF tomo series");
  }

  return safeJson<any>(res);
}


export function resolveBackendUrl(raw?: string | null): string | null {
  if (!raw) return null;

  const value = String(raw).trim();
  if (!value) return null;

  if (
    value.startsWith("http://") ||
    value.startsWith("https://") ||
    value.startsWith("data:") ||
    value.startsWith("blob:")
  ) {
    return value;
  }

  if (value.startsWith("/")) {
    return `${BASE_URL}${value}`;
  }

  return `${BASE_URL}/${value}`;
}

export async function fetchJsonUrl(
  url: string,
  opts: {
    signal?: AbortSignal;
    cache?: RequestCache;
  } = {},
): Promise<any> {
  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
    cache: opts.cache ?? "default",
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch JSON resource");
  }

  return safeJson<any>(response);
}

/** A fingerprint of what the project graph shows; it changes when protocols are added, removed, renamed, relaunched or rewired. */
/** Runs of the user's projects that ended since "since" (the "now" of the previous call). */
export async function fetchProtocolActivity(since?: string | null): Promise<ProtocolActivity> {
  const query = since ? `?since=${encodeURIComponent(since)}` : "";
  const res = await fetchWithAuth(`${BASE_URL}/workspace/protocol-activity${query}`, { method: "GET", cache: "no-store" });
  if (!res.ok) throw await toApiError(res, "The protocol activity could not be read");
  const raw = await safeJson<any>(res);
  return {
    now: String(raw?.now ?? ""),
    live: Number(raw?.live ?? 0),
    events: Array.isArray(raw?.events) ? raw.events : [],
  };
}

export async function fetchProjectRevision(projectId: Id): Promise<ProjectRevision> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/revision`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) throw await toApiError(res, "The project revision could not be read");
  const raw = await safeJson<any>(res);
  return { revision: String(raw?.revision ?? ""), protocols: Number(raw?.protocols ?? 0) };
}

function monitorAcquisitions(raw: unknown): StreamingMonitorAcquisition[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((item: any) => item && typeof item.setId === "number")
    .map((item: any) => ({
      setId: item.setId,
      stage: ["micrographs", "tiltseries", "tiltseriesmovies"].includes(item.stage) ? item.stage : "movies",
      protocolId: String(item.protocolId ?? ""), label: String(item.label ?? ""),
      outputName: String(item.outputName ?? ""), items: Number(item.items) || 0, streaming: Boolean(item.streaming),
      lastItemAt: item.lastItemAt ?? null,
    }));
}

const FLOW_STATES = new Set(["active", "paused", "stopped", "finished"]);

function monitorFlow(raw: any): StreamingMonitorFlow | null {
  if (!raw || typeof raw !== "object" || !FLOW_STATES.has(raw.acquisition)) return null;
  const minutes = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
  return {
    acquisition: raw.acquisition,
    unit: raw.unit === "micrographs" || raw.unit === "tilt series" ? raw.unit : "movies",
    activityUnit: raw.activityUnit === "micrographs" || raw.activityUnit === "tilts" ? raw.activityUnit
      : raw.unit === "micrographs" ? "micrographs" : "movies",
    items: Number(raw.items) || 0,
    protocolId: String(raw.protocolId ?? ""),
    label: String(raw.label ?? ""),
    lastItemAt: raw.lastItemAt ?? null,
    idleMinutes: minutes(raw.idleMinutes),
    importClosesInMinutes: minutes(raw.importClosesInMinutes),
    finishedAt: raw.finishedAt ?? null,
    protocolStatus: raw.protocolStatus ?? undefined,
    stalled: (Array.isArray(raw.stalled) ? raw.stalled : []).map((stage: any) => ({
      stage: stage.stage, protocolId: String(stage.protocolId ?? ""), label: String(stage.label ?? ""),
      behind: Number(stage.behind) || 0, minutes: Number(stage.minutes) || 0,
      protocolStatus: String(stage.protocolStatus ?? ""),
    })),
    complete: Boolean(raw.complete),
  };
}

export async function fetchStreamingMonitor(projectId: Id, query: StreamingMonitorQuery = {}): Promise<StreamingMonitor> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor${suffix}`,
    { method: "GET", cache: "no-store" },
  );
  if (!res.ok) throw await toApiError(res, "The streaming monitor could not be read");
  const raw = await safeJson<any>(res);
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  const series = raw?.series && typeof raw.series === "object" ? raw.series : {};
  const picking = raw?.picking && typeof raw.picking === "object" ? raw.picking : {};
  const dose = raw?.dose && typeof raw.dose === "object" ? raw.dose : {};
  const exposures = raw?.exposures;
  const positiveId = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
  const validExposures = exposures && positiveId(exposures.setId) && positiveId(exposures.windowSize)
    && (exposures.ctfSetId === null || positiveId(exposures.ctfSetId)) && Array.isArray(exposures.points)
    && exposures.points.every((row: any) => row && positiveId(row.id) && positiveId(row.importRowId)
      && typeof row.aligned === "boolean" && typeof row.ctfReady === "boolean"
      && (row.point === null ? !row.ctfReady : row.point?.id === row.id))
    && new Set(exposures.points.map((row: any) => row.id)).size === exposures.points.length
    && new Set(exposures.points.map((row: any) => row.importRowId)).size === exposures.points.length;
  return {
    now: String(raw?.now ?? ""),
    streaming: Boolean(raw?.streaming),
    acquisitions: monitorAcquisitions(raw?.acquisitions),
    acquisitionSetId: typeof raw?.acquisitionSetId === "number" ? raw.acquisitionSetId : null,
    stages: list(raw?.stages),
    flow: monitorFlow(raw?.flow),
    micrographsOutputs: list(raw?.micrographsOutputs),
    ctfOutputs: list(raw?.ctfOutputs),
    coordinatesOutputs: list(raw?.coordinatesOutputs),
    particlesOutputs: list(raw?.particlesOutputs),
    classesOutputs: list(raw?.classesOutputs),
    thresholds: raw?.thresholds && typeof raw.thresholds === "object" ? raw.thresholds : {},
    exposures: validExposures ? { ...exposures, points: exposures.points.map((row: any) => ({ ...row,
      point: row.point ? { ...row.point, alerts: list(row.point.alerts) } : null,
    })) } : null,
    series: {
      setId: series.setId ?? null,
      kind: series.kind === "ctf" || series.kind === "micrographs" ? series.kind : null,
      reset: Boolean(series.reset),
      lastRowId: series.lastRowId ?? null,
      more: Boolean(series.more),
      points: list(series.points).map((point: any) => ({ ...point, alerts: list(point?.alerts) })),
    },
    classes: raw?.classes && typeof raw.classes === "object" && Array.isArray(raw.classes.classes)
      ? raw.classes : null,
    tomography: Boolean(raw?.tomography),
    dose: {
      key: dose.key != null ? String(dose.key) : null,
      label: dose.label ?? null,
      reset: Boolean(dose.reset),
      lastRowId: dose.lastRowId ?? null,
      more: Boolean(dose.more),
      points: list(dose.points).map((point: any) => ({ ...point, discarded: Boolean(point?.discarded),
                                                       alerts: list(point?.alerts) })),
    },
    picking: {
      setId: picking.setId ?? null,
      reset: Boolean(picking.reset),
      lastRowId: picking.lastRowId ?? null,
      complete: picking.complete !== false,
      counts: picking.counts && typeof picking.counts === "object" ? picking.counts : {},
      protocolId: picking.protocolId != null ? String(picking.protocolId) : null,
      outputName: picking.outputName ?? null,
      boxSize: typeof picking.boxSize === "number" && picking.boxSize > 0 ? picking.boxSize : null,
    },
  };
}

function monitorQuery(query: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  return params.toString() ? `?${params.toString()}` : "";
}

export async function fetchTomoMonitor(projectId: Id, query: TomoMonitorQuery = {}): Promise<TomoMonitor> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor/tomo${monitorQuery(query)}`,
    { method: "GET", cache: "no-store" },
  );
  if (!res.ok) throw await toApiError(res, "The tomography monitor could not be read");
  const raw = await safeJson<any>(res);
  const list = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    now: String(raw?.now ?? ""),
    streaming: Boolean(raw?.streaming),
    acquisitions: monitorAcquisitions(raw?.acquisitions),
    acquisitionSetId: typeof raw?.acquisitionSetId === "number" ? raw.acquisitionSetId : null,
    stages: list(raw?.stages),
    flow: monitorFlow(raw?.flow),
    tiltSeriesOutputs: list(raw?.tiltSeriesOutputs),
    ctfOutputs: list(raw?.ctfOutputs),
    alignedOutputs: list(raw?.alignedOutputs),
    tomogramsOutputs: list(raw?.tomogramsOutputs),
    pickingOutputs: list(raw?.pickingOutputs),
    tomograms: raw?.tomograms && typeof raw.tomograms === "object" ? raw.tomograms : null,
    thresholds: raw?.thresholds && typeof raw.thresholds === "object" ? raw.thresholds : {},
    tiltSeries: list(raw?.tiltSeries).map((row: any) => ({ ...row, alerts: list(row?.alerts) })),
  };
}

export async function fetchTomoMonitorTiltSeries(
  projectId: Id,
  tsId: string,
  query: { tsSetId?: number | null } = {},
): Promise<{ tsId: string; tilts: TomoMonitorTilt[] }> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor/tomo/tiltseries${monitorQuery({ tsId, ...query })}`,
    { method: "GET", cache: "no-store" },
  );
  if (!res.ok) throw await toApiError(res, "The tilt series could not be read");
  const raw = await safeJson<any>(res);
  return { tsId: String(raw?.tsId ?? tsId), tilts: Array.isArray(raw?.tilts) ? raw.tilts : [] };
}

export async function fetchTomoMonitorSliceObjectUrl(
  projectId: Id,
  setId: number,
  itemId: number,
  opts: { size?: number; signal?: AbortSignal } = {},
): Promise<MonitorObjectUrlResult> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor/tomo/tomograms/${setId}/${itemId}/slice${monitorQuery({ size: opts.size })}`,
    { method: "GET", cache: "default", signal: opts.signal },
  );
  if (!res.ok) throw await toApiError(res, "The tomogram slice could not be read");
  const url = URL.createObjectURL(await res.blob());
  return { url, revoke: () => URL.revokeObjectURL(url) };
}

/** PUT replaces the project thresholds; send all current values to preserve untouched limits. */
export async function saveStreamingMonitorThresholds(
  projectId: Id,
  thresholds: Partial<StreamingMonitorThresholds>,
): Promise<StreamingMonitorThresholds> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor/thresholds`,
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(thresholds) },
  );
  if (!res.ok) throw await toApiError(res, "The monitor thresholds could not be saved");
  const raw = await safeJson<any>(res);
  return raw?.thresholds ?? {};
}

export async function fetchMonitorWorkflowFilters(projectId: Id): Promise<MonitorWorkflowFilter[]> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor/filters`, { method: "GET" },
  );
  if (!res.ok) throw await toApiError(res, "The filters of the workflow could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.filters) ? raw.filters : [];
}

export async function applyMonitorThresholdsToWorkflow(projectId: Id): Promise<MonitorWorkflowFilter[]> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/monitor/filters/apply`, { method: "POST" },
  );
  if (!res.ok) throw await toApiError(res, "The thresholds could not be applied to the workflow");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.filters) ? raw.filters : [];
}

export async function fetchProjectOverview(projectId: Id): Promise<ProjectOverview> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/overview`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) throw await toApiError(res, "The project overview could not be read");
  const raw = await safeJson<any>(res);
  const runs = (value: unknown) => (Array.isArray(value) ? value : []);
  return {
    now: String(raw?.now ?? ""),
    protocols: Number(raw?.protocols ?? 0),
    counts: raw?.counts && typeof raw.counts === "object" ? raw.counts : {},
    computeSeconds: Number(raw?.computeSeconds ?? 0),
    running: runs(raw?.running),
    failed: runs(raw?.failed),
    recent: runs(raw?.recent),
    longest: runs(raw?.longest),
    results: runs(raw?.results) as ProjectResult[],
  };
}

/** Mark an output as a final result of the project, or no longer; the results as they are now. */
export async function changeProjectResult(projectId: Id, protocolId: string, outputName: string,
                                          marked: boolean, note = ""): Promise<ProjectResult[]> {
  const base = `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/results`;
  const res = marked
    ? await fetchWithAuth(base, { method: "POST", headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ protocolId, outputName, note }) })
    : await fetchWithAuth(`${base}?${new URLSearchParams({ protocolId, outputName })}`, { method: "DELETE" });
  if (!res.ok) throw await toApiError(res, "The final result could not be changed");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.results) ? raw.results : [];
}

/** The outputs marked as the project's final results. */
export async function fetchProjectResults(projectId: Id): Promise<ProjectResult[]> {
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/results`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) throw await toApiError(res, "The final results could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.results) ? raw.results : [];
}

export async function fetchProtocolLaunches(projectId: Id, protocolId: Id): Promise<ProtocolLaunch[]> {
  const res = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/launches`,
    { method: "GET", cache: "no-store" },
  );
  if (!res.ok) throw await toApiError(res, "The launch history could not be read");
  const raw = await safeJson<any>(res);
  return Array.isArray(raw?.launches) ? raw.launches : [];
}

export async function fetchProjectDiskUsage(projectId: Id, opts: { refresh?: boolean } = {}): Promise<ProjectDiskUsage> {
  const query = opts.refresh ? "?refresh=true" : "";
  const res = await fetchWithAuth(`${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/disk-usage${query}`, {
    method: "GET",
    cache: "no-store",
  });
  if (!res.ok) throw await toApiError(res, "The disk usage could not be read");
  const raw = await safeJson<any>(res);
  return {
    computedAt: raw?.computedAt ? String(raw.computedAt) : null,
    totalBytes: raw?.totalBytes === null || raw?.totalBytes === undefined ? null : Number(raw.totalBytes),
    protocols: Array.isArray(raw?.protocols) ? raw.protocols : [],
    computing: Boolean(raw?.computing),
  };
}

export async function fetchProjectThumbnails(
  projectId: Id,
  opts: ProjectThumbnailListOptions = {},
): Promise<ProjectThumbnailList> {
  const params = new URLSearchParams({
    scope: opts.scope ?? "card",
    size: String(opts.size ?? 256),
  });
  if (opts.maxProtocols != null) params.set("maxProtocols", String(opts.maxProtocols));
  if (opts.maxOutputsPerProtocol != null) params.set("maxOutputsPerProtocol", String(opts.maxOutputsPerProtocol));
  const res = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/thumbnails?${params}`, {
    method: "GET",
    cache: "no-store",
    signal: opts.signal,
  });
  if (!res.ok) {
    throw await toApiError(res, "Failed to list the project thumbnails");
  }
  return safeJson<ProjectThumbnailList>(res);
}

// Thumbnail images by URL. A URL names the signature of its output, so its
// image never changes: each one is downloaded once per page.
const THUMBNAIL_IMAGE_CACHE_LIMIT = 400;
const thumbnailImages = new Map<string, Promise<string | null>>();

// Waits between requests while the server is still drawing a thumbnail (202).
const THUMBNAIL_RETRY_DELAYS_MS = [400, 700, 1000, 1500, 2000, 3000, 3000, 4000, 5000, 5000, 6000, 8000];

function waitFor(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

async function downloadThumbnailImage(url: string, signal?: AbortSignal): Promise<string | null> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchWithAuth(url, { method: "GET", cache: "default", signal });
    if (res.status === 202) {
      if (attempt >= THUMBNAIL_RETRY_DELAYS_MS.length) return null;
      await waitFor(THUMBNAIL_RETRY_DELAYS_MS[attempt], signal);
      continue;
    }
    if (res.status === 404) return null;
    if (!res.ok) {
      throw await toApiError(res, "Failed to fetch the thumbnail");
    }
    return URL.createObjectURL(await res.blob());
  }
}

export function fetchThumbnailImageObjectUrl(
  url: string,
  opts: { signal?: AbortSignal } = {},
): Promise<string | null> {
  const resolved = resolveBackendUrl(url) ?? url;
  const cached = thumbnailImages.get(resolved);
  if (cached) {
    // Most recently used last.
    thumbnailImages.delete(resolved);
    thumbnailImages.set(resolved, cached);
    return cached;
  }
  const download = downloadThumbnailImage(resolved, opts.signal).catch((error) => {
    // A failed or cancelled download is not remembered.
    thumbnailImages.delete(resolved);
    throw error;
  });
  thumbnailImages.set(resolved, download);
  while (thumbnailImages.size > THUMBNAIL_IMAGE_CACHE_LIMIT) {
    const [oldestUrl, oldest] = thumbnailImages.entries().next().value as [string, Promise<string | null>];
    thumbnailImages.delete(oldestUrl);
    void oldest.then((objectUrl) => objectUrl && URL.revokeObjectURL(objectUrl)).catch(() => undefined);
  }
  return download;
}

export async function fetchBlobObjectUrl(
  url: string,
  opts: {
    signal?: AbortSignal;
    cache?: RequestCache;
  } = {},
): Promise<string> {
  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
    cache: opts.cache ?? "default",
  });

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch binary resource");
  }

  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function resolveProtocolRelationCandidates(
  projectId: Id,
  payload: ProtocolRelationCandidatesPayload,
): Promise<ProtocolRelationCandidatesResult> {
  const url = `${BASE_URL}/projects/${projectId}/relations/candidates`;

  const response = await fetchWithAuth(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      protocolClassName: payload.protocolClassName,
      paramName: payload.paramName,
      formValues: payload.formValues ?? {},
    }),
  });

  if (!response.ok) {
    throw await toApiError(
      response,
      "Failed to resolve protocol relation candidates",
    );
  }

  const raw = await safeJson<any>(
    response
  );

  return {
    paramName: String(
      raw?.paramName ??
      payload.paramName
    ),
    relationName: String(
      raw?.relationName ??
      ""
    ),
    values: Array.isArray(
      raw?.values
    )
      ? raw.values
          .map((value: any) =>
            String(value ?? "").trim()
          )
          .filter(Boolean)
      : [],
  };
}


export async function runProtocolViewerWizard(
  projectId: Id,
  protocolId: Id,
  payload: RunProtocolViewerWizardPayload,
): Promise<unknown> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/viewers/wizard`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, preview: payload.preview ?? null }),
    },
  );
  if (!response.ok) {
    throw await toApiError(response, "Failed to run the viewer wizard");
  }
  return response.json();
}

export async function runProtocolWizard(
  projectId: Id,
  payload: RunProtocolWizardPayload,
): Promise<unknown> {
  const response = await fetchWithAuth(`${BASE_URL}/projects/${projectId}/wizards/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, preview: payload.preview ?? null }),
  });
  if (!response.ok) {
    throw await toApiError(response, "Failed to run the wizard");
  }
  return response.json();
}

export async function listCoords2dMicrographs(
  projectId: Id,
  protocolId: Id,
  outputName: string,
): Promise<Coords2dMicrographsResult> {
  const enc = encodeURIComponent;
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}/coords2d/micrographs`,
    { method: "GET" },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch 2D coordinate micrographs");
  }

  return safeJson<Coords2dMicrographsResult>(response);
}

export async function fetchCoords2dForMicrograph(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  micId: Id,
): Promise<Coords2dPoint[]> {
  const enc = encodeURIComponent;

  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}/coords2d/micrographs/${enc(String(micId))}/coordinates`,
    { method: "GET" },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to fetch 2D coordinates");
  }

  const raw = await safeJson<any>(response);
  return Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.coordinates)
      ? raw.coordinates
      : [];
}

export async function fetchCoords2dMicrographImageObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  micId: Id,
  opts: { size?: number; format?: "png" | "webp" | "jpeg"; signal?: AbortSignal } = {},
): Promise<ObjectUrlResult> {
  const enc = encodeURIComponent;
  const params = new URLSearchParams();
  if (opts.size) params.set("size", String(opts.size));
  if (opts.format) params.set("format", opts.format);

  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}` +
    `/coords2d/micrographs/${enc(String(micId))}/image?${params.toString()}`;

  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await toApiError(
      response,
      "Failed to fetch 2D micrograph image",
    );
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);

  const originalWidth = Number(
    response.headers.get("X-Preview-Original-Width"),
  );

  const originalHeight = Number(
    response.headers.get("X-Preview-Original-Height"),
  );

  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
    originalWidth:
      Number.isFinite(originalWidth) && originalWidth > 0
        ? originalWidth
        : null,
    originalHeight:
      Number.isFinite(originalHeight) && originalHeight > 0
        ? originalHeight
        : null,
  };
}

export async function fetchCoords2dMicrographThumbnailObjectUrl(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  micId: Id,
  opts: { size?: number; format?: "png" | "webp" | "jpeg"; signal?: AbortSignal } = {},
): Promise<ObjectUrlResult> {
  const enc = encodeURIComponent;
  const params = new URLSearchParams();
  if (opts.size) params.set("size", String(opts.size));
  if (opts.format) params.set("format", opts.format);

  const url =
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}` +
    `/coords2d/micrographs/${enc(String(micId))}/thumbnail?${params.toString()}`;

  // Mirrors fetchCoords2dMicrographImageObjectUrl: the thumbnail endpoint
  // returns the same X-Preview-Original-* headers as the full image (see
  // ScipionAPI's coords2d_service.py _resolveMicrographImageContent), so a
  // caller can use a thumbnail as a correctly-scaled placeholder while the
  // full-resolution image is still loading.
  const response = await fetchWithAuth(url, {
    method: "GET",
    signal: opts.signal,
  });

  if (!response.ok) {
    throw await toApiError(
      response,
      "Failed to fetch 2D micrograph thumbnail",
    );
  }

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);

  const originalWidth = Number(
    response.headers.get("X-Preview-Original-Width"),
  );

  const originalHeight = Number(
    response.headers.get("X-Preview-Original-Height"),
  );

  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
    originalWidth:
      Number.isFinite(originalWidth) && originalWidth > 0
        ? originalWidth
        : null,
    originalHeight:
      Number.isFinite(originalHeight) && originalHeight > 0
        ? originalHeight
        : null,
  };
}

/* ======================= XMIPP PARTICLE PICKING SESSION ======================= */

function pickingUrl(projectId: Id, protocolId: Id, path: string): string {
  return `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/protocols/${encodeURIComponent(String(protocolId))}/picking${path}`;
}

/** Micrographs, particle size and mode of a protocol's picking session. */
export async function fetchPickingSession(projectId: Id, protocolId: Id): Promise<PickingSession> {
  const response = await fetchWithAuth(pickingUrl(projectId, protocolId, "/session"), { method: "GET", cache: "no-store" });
  if (!response.ok) throw await toApiError(response, "The picking session could not be opened");
  return safeJson<PickingSession>(response);
}

export async function fetchPickingParticles(projectId: Id, protocolId: Id, micId: Id): Promise<PickingParticles> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/coordinates`),
    { method: "GET", cache: "no-store" },
  );
  if (!response.ok) throw await toApiError(response, "The picked particles could not be loaded");
  return safeJson<PickingParticles>(response);
}

export async function savePickingParticles(
  projectId: Id, protocolId: Id, micId: Id, coordinates: Array<{ id?: string; x: number; y: number }>,
  threshold?: number,
): Promise<void> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/coordinates`),
    { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(threshold === undefined ? { coordinates } : { coordinates, threshold }) },
  );
  if (!response.ok) throw await toApiError(response, "The picked particles could not be saved");
}

export async function savePickingSettings(
  projectId: Id, protocolId: Id, settings: number | PickingSettings,
): Promise<void> {
  // A number is the particle size (the viewer's box size).
  const body = typeof settings === "number" ? { particleSize: settings } : settings;
  const response = await fetchWithAuth(pickingUrl(projectId, protocolId, "/settings"), {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw await toApiError(response, "The picker settings could not be saved");
}

/** A particle just picked: where it goes once centered on the templates (it also joins them). */
export async function pickPickingParticle(
  projectId: Id, protocolId: Id, micId: Id, x: number, y: number, center: boolean,
): Promise<PickingPickResult> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/pick`),
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ x, y, center }) },
  );
  if (!response.ok) throw await toApiError(response, "The particle could not be centered");
  return safeJson<PickingPickResult>(response);
}

/** A manual particle moved by the user joins the templates. */
export async function pickingParticleMoved(projectId: Id, protocolId: Id, micId: Id, x: number, y: number): Promise<void> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/moved`),
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ x, y }) },
  );
  if (!response.ok) throw await toApiError(response, "The templates could not be updated");
}

/** The picker's templates side by side; null while there are none. */
export async function fetchPickingTemplatesObjectUrl(
  projectId: Id, protocolId: Id, opts: { size?: number; signal?: AbortSignal } = {},
): Promise<(ObjectUrlResult & { count: number }) | null> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/templates/image?size=${opts.size ?? 128}`),
    { method: "GET", cache: "no-store", signal: opts.signal },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw await toApiError(response, "The templates could not be loaded");
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
    originalWidth: null,
    originalHeight: null,
    count: Number(response.headers.get("X-Templates-Count")) || 0,
  };
}

export async function fetchPickingMicrographImageObjectUrl(
  projectId: Id, protocolId: Id, micId: Id,
  opts: { size?: number; format?: "png" | "webp" | "jpeg"; signal?: AbortSignal } = {},
): Promise<ObjectUrlResult> {
  const params = new URLSearchParams();
  if (opts.size) params.set("size", String(opts.size));
  if (opts.format) params.set("format", opts.format);
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/image?${params.toString()}`),
    { method: "GET", signal: opts.signal },
  );
  if (!response.ok) throw await toApiError(response, "The micrograph image could not be loaded");
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const width = Number(response.headers.get("X-Preview-Original-Width"));
  const height = Number(response.headers.get("X-Preview-Original-Height"));
  return {
    url: objectUrl,
    revoke: () => URL.revokeObjectURL(objectUrl),
    originalWidth: Number.isFinite(width) && width > 0 ? width : null,
    originalHeight: Number.isFinite(height) && height > 0 ? height : null,
  };
}

/** Picking protocols of the project whose running step waits for the web picker. */
export async function fetchOpenPickingSessions(projectId: Id): Promise<OpenPickingSession[]> {
  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${encodeURIComponent(String(projectId))}/picking/open-sessions`,
    { method: "GET", cache: "no-store" },
  );
  if (!response.ok) throw await toApiError(response, "The picking sessions could not be checked");
  const raw = await safeJson<any>(response);
  return Array.isArray(raw?.sessions) ? raw.sessions : [];
}

/** The web picker was closed: the protocol's interactive step finishes. */
export async function closePickingSession(projectId: Id, protocolId: Id): Promise<void> {
  const response = await fetchWithAuth(pickingUrl(projectId, protocolId, "/close"), { method: "POST" });
  if (!response.ok) throw await toApiError(response, "The picking session could not be closed");
}

/** Trains Xmipp's picker with the manual particles and autopicks this micrograph. */
export async function trainPickingClassifier(projectId: Id, protocolId: Id, micId: Id): Promise<void> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/train`),
    { method: "POST" },
  );
  if (!response.ok) throw await toApiError(response, "The picker could not be trained");
}

/** Learns from this micrograph's corrections and autopicks the next one. */
export async function correctPickingAndAutopickNext(
  projectId: Id, protocolId: Id, micId: Id, nextMicId: Id | null,
): Promise<void> {
  const response = await fetchWithAuth(
    pickingUrl(projectId, protocolId, `/micrographs/${encodeURIComponent(String(micId))}/next`),
    { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nextMicId: nextMicId == null ? null : String(nextMicId) }) },
  );
  if (!response.ok) throw await toApiError(response, "The next micrograph could not be autopicked");
}

/** Registers the session particles as a coordinates output of the protocol. */
export async function createPickingCoordinates(projectId: Id, protocolId: Id): Promise<CreateCoords2dOutputResult> {
  const response = await fetchWithAuth(pickingUrl(projectId, protocolId, "/coordinates"), { method: "POST" });
  if (!response.ok) throw await toApiError(response, "The coordinates could not be created");
  const raw = await safeJson<any>(response);
  return {
    success: raw?.success === true,
    outputName: String(raw?.outputName ?? ""),
    totalCoordinates: Number(raw?.totalCoordinates ?? 0),
    message: String(raw?.message ?? ""),
  } as CreateCoords2dOutputResult;
}

export async function createCoords2dOutputFromCurrentCoordinates(
  projectId: Id,
  protocolId: Id,
  outputName: string,
  payload: CreateCoords2dOutputPayload,
): Promise<CreateCoords2dOutputResult> {
  const enc = encodeURIComponent;

  const response = await fetchWithAuth(
    `${BASE_URL}/projects/${projectId}/protocols/${protocolId}/outputs/${enc(outputName)}/coords2d/create-output`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
    },
  );

  if (!response.ok) {
    throw await toApiError(response, "Failed to create coordinates output");
  }

  const raw = await safeJson<any>(response);

  return {
    success: raw?.success === true,
    outputName: String(raw?.outputName ?? ""),
    totalCoordinates:
      typeof raw?.totalCoordinates === "number" ? raw.totalCoordinates : undefined,
    message: raw?.message ? String(raw.message) : undefined,
  };
}
