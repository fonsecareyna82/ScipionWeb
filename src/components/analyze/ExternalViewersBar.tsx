import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Tooltip,
  Typography,
} from "@mui/material";
import { OpenInNew as OpenExternalIcon } from "@mui/icons-material";
import toast from "react-hot-toast";
import { useProjectService } from "@/ProjectServiceContext";
import { remoteDisplaysAvailable, showRemoteDisplay } from "@/api/remoteDisplays";
import type {
  ExternalViewerDescriptor,
  Id,
} from "@/services/ProjectService";

// Loaded when a viewer with a form is opened: it brings the result viewers with it
const ProtocolViewerDiscoveryDialog = lazy(() => import("@/components/protocol/ProtocolViewerDiscoveryDialog"));

type ExternalViewersBarProps = {
  projectId: Id;
  protocolId: Id;
  outputName: string;
  objectId?: Id;
  objectKind?: string;
  disabled?: boolean;
  loadDelayMs?: number;
  /** Only the viewers that have a form (e.g. a Set's dedicated viewers), shown once known. */
  formViewersOnly?: boolean;
};

const externalViewersCache = new Map<string, ExternalViewerDescriptor[]>();

function buildExternalViewersCacheKey(params: {
  projectId: Id;
  protocolId: Id;
  outputName: string;
  objectId?: Id;
  objectKind?: string;
}) {
  return [
    String(params.projectId),
    String(params.protocolId),
    params.outputName,
    String(params.objectId ?? ""),
    params.objectKind ?? "",
  ].join("::");
}

function getErrorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const data = (error as any).data;
    const detail = data?.detail ?? (error as any).detail;
    const message = (error as any).message;

    if (Array.isArray(detail)) {
      return detail.map(String).join("\n");
    }

    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }

    if (detail && typeof detail === "object" && typeof detail.message === "string") {
      return detail.message;
    }

    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }

  return "Operation failed";
}

export default function ExternalViewersBar({
  projectId,
  protocolId,
  outputName,
  objectId,
  objectKind,
  disabled = false,
  loadDelayMs = 600,
  formViewersOnly = false,
}: ExternalViewersBarProps) {
  const svc = useProjectService();

  const [viewers, setViewers] = useState<ExternalViewerDescriptor[]>([]);
  const [loading, setLoading] = useState(false);
  const [launchingViewerId, setLaunchingViewerId] = useState<string | null>(null);
  const [formViewer, setFormViewer] = useState<ExternalViewerDescriptor | null>(null);
  // The server shows the viewer's window in a browser tab: no data leaves it
  const [inBrowser, setInBrowser] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void remoteDisplaysAvailable().then((available) => {
      if (!cancelled) setInBrowser(available);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const cacheKey = useMemo(
    () => buildExternalViewersCacheKey({ projectId, protocolId, outputName, objectId, objectKind }),
    [projectId, protocolId, outputName, objectId, objectKind],
  );

  const hasRequiredContext = useMemo(() => {
    return Boolean(
      projectId !== null &&
      projectId !== undefined &&
      protocolId !== null &&
      protocolId !== undefined &&
      outputName,
    );
  }, [projectId, protocolId, outputName]);

  useEffect(() => {
    if (!hasRequiredContext || typeof (svc as any).listExternalViewers !== "function") {
      setViewers([]);
      setLoading(false);
      return;
    }

    const cachedViewers = externalViewersCache.get(cacheKey);
    if (cachedViewers) {
      setViewers(cachedViewers);
      setLoading(false);
      return;
    }

    if (disabled) {
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    let timer: number | null = null;

    async function loadExternalViewers() {
      try {
        setLoading(true);

        const result = await (svc as any).listExternalViewers(
          projectId,
          protocolId,
          outputName,
          {
            objectId,
            objectKind,
            signal: controller.signal,
          },
        );

        if (cancelled) return;

        const nextViewers = Array.isArray(result) ? result : [];
        externalViewersCache.set(cacheKey, nextViewers);
        setViewers(nextViewers);
      } catch (error: any) {
        if (controller.signal.aborted || cancelled) return;

        setViewers([]);

        if (error?.status !== 404) {
          console.warn("Failed to load external viewers", error);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    timer = window.setTimeout(() => {
      void loadExternalViewers();
    }, Math.max(0, loadDelayMs));

    return () => {
      cancelled = true;
      if (timer != null) {
        window.clearTimeout(timer);
      }
      controller.abort();
    };
  }, [hasRequiredContext, disabled, svc, projectId, protocolId, outputName, objectKind, cacheKey, loadDelayMs]);

  const handleLaunchViewer = async (viewer: ExternalViewerDescriptor) => {
    if (disabled || !viewer.available) return;

    // A viewer with a form shows it here, as the protocol viewers do
    if (viewer.formViewerId) {
      setFormViewer(viewer);
      return;
    }

    if (typeof (svc as any).launchExternalViewer !== "function") {
      toast.error("External viewers are not available in this service.");
      return;
    }

    try {
      setLaunchingViewerId(viewer.id);

      const result = await (svc as any).launchExternalViewer(
        projectId,
        protocolId,
        outputName,
        viewer.id,
        {
          objectId,
          objectKind,
          ...(inBrowser ? { inBrowser: true } : {}),
        },
      );

      if (inBrowser && result?.display) {
        // A window of the web shows it, over every page
        showRemoteDisplay(result.display);
      } else {
        toast.success(result?.message || `${viewer.label} launch requested.`);
      }
    } catch (error) {
      console.error("Failed to launch external viewer", error);
      toast.error(getErrorMessage(error));
    } finally {
      setLaunchingViewerId(null);
    }
  };

  const shownViewers = formViewersOnly ? viewers.filter((viewer) => viewer.formViewerId) : viewers;

  if ((!loading || formViewersOnly) && shownViewers.length === 0) {
    return null;
  }

  return (
    <Box
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 0.75,
        flexWrap: "wrap",
        minWidth: 0,
      }}
    >

      {loading ? (
        <CircularProgress size={16} />
      ) : (
        shownViewers.map((viewer) => {
          const isLaunching = launchingViewerId === viewer.id;
          const isDisabled = disabled || !viewer.available || isLaunching;

          const title =
            viewer.available
              ? inBrowser
                ? `Open with ${viewer.label} on the server, in a window here`
                : `Open with ${viewer.label}`
              : viewer.reason || `${viewer.label} is not available`;

          return (
            <Tooltip key={viewer.id} title={title}>
              <span>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={
                    isLaunching ? (
                      <CircularProgress size={14} />
                    ) : (
                      <OpenExternalIcon fontSize="small" />
                    )
                  }
                  disabled={isDisabled}
                  onClick={() => handleLaunchViewer(viewer)}
                  sx={{
                    textTransform: "none",
                    minHeight: 28,
                    px: 1,
                  }}
                >
                  {viewer.label}
                </Button>
              </span>
            </Tooltip>
          );
        })
      )}
      {formViewer?.formViewerId && (
        <Suspense fallback={null}>
          <ProtocolViewerDiscoveryDialog
            open
            onClose={() => setFormViewer(null)}
            projectId={projectId ?? null}
            protocolId={protocolId ?? null}
            objectViewer={{
              viewerId: formViewer.formViewerId,
              label: formViewer.label,
              target: { outputName, itemId: objectId != null && String(objectId) !== "" ? String(objectId) : null },
            }}
          />
        </Suspense>
      )}
    </Box>
  );
}
