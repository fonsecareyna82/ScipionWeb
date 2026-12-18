// src/components/analyze/analyze-output-dialog.tsx
import { useProjectService } from "@/ProjectServiceContext";
import { createAppTheme } from "@/theme/muiTheme";
import { useDisplayPreferences } from "@/theme/displayPreferences";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Box,
  Chip,
  Typography,
} from "@mui/material";

import {
  ThemeProvider as MuiThemeProvider,
} from "@mui/material/styles";

import {
  ExternalLink,
} from "lucide-react";

import toast from "react-hot-toast";


import {
  useTheme as useScipionTheme,
} from "@/context/ThemeContext";

import FloatingWindow from "@/components/ui/floating-window/FloatingWindow";

import ExternalWindowPortal, {
  DetachableContentMount,
  PersistentContentPortal,
  openExternalWindow,
} from "@/components/ui/external-window/ExternalWindowPortal";

import { MetadataViewer } from "./metadata-viewer";
import VolumeViewer from "./volume-viewer";
import { isAtomicModelOutputClass } from "./atomic-model-preview";
import AtomicModelViewer from "./atomic-model-viewer";
import { ImagePreviewDialog, type ImagePreviewSource } from "./image-preview-dialog";
import Coords2dViewer, { type Coords2dDataSource } from "./coords2d-viewer";
import IntegratedTomographyViewer from "./integrated-tomography-viewer";
import FscViewer from "./fsc-viewer";
import CtfViewer from "./ctf-viewer";
import ExternalViewersBar from "./ExternalViewersBar";

type AnalyzeOutputRef = { paramClass: string; value: string; info: string };

type AnalyzeOutputDialogProps = {
  open: boolean;
  onClose: () => void;
  projectId: string | number;
  protocolId: string | number;
  protocolLabel: string;
  protocolStatus?: string | null;
  outputName: string;
  outputRaw: any | null;
  /** Shown instead of outputName, e.g. for a file opened by a protocol viewer. */
  displayName?: string;
  /** Open a metadata file (not a stored output) on this table or block. */
  metadataFile?: { initialTable?: string | null } | null;
  /** Coordinates from somewhere else than the output, e.g. a picking session. */
  coords2dSource?: Coords2dDataSource | null;
};

function normalizedKind(k?: string) {
  return (k ?? "").replace(/\s+/g, "").toLowerCase();
}

function isVolumeKind(k?: string) {
  const s = normalizedKind(k);
  // 3D masks are volumes too, the tomography ones included, and so is a single subtomogram or average.
  return s === "volume" || s === "volumemask" || s === "setofvolumes" || s === "tomomask" || s === "setoftomomasks" ||
    s === "setofvolumemasks" || s === "subtomogram" || s === "averagesubtomogram";
}

// Atomic models (PDB/mmCIF files), one or a set of them
const isAtomicModelKind = isAtomicModelOutputClass;

// One 2D image (e.g. a 2D mask): shown in the image dialog, from its only slice
function isSingleImageKind(k?: string) {
  return normalizedKind(k) === "mask";
}

function isCoords2dKind(k?: string) {
  const s = normalizedKind(k);
  return s.includes("setofcoordinates") && !s.includes("setofcoordinates3d");
}

function isCoords3dKind(k?: string) {
  return normalizedKind(k).includes("setofcoordinates3d");
}

function isTiltSeriesKind(k?: string) {
  const s = normalizedKind(k);
  return s.includes("setoftiltseries") && s !== "setoftiltseriesm";
}

function isCTFTomoSeriesKind(k?: string) {
  return normalizedKind(k).includes("setofctftomoseries");
}

function isSetOfCTFKind(k?: string) {
  return normalizedKind(k) === "setofctf";
}

function isTomographyIntegratedKind(k?: string) {
  return isCoords3dKind(k) || isTiltSeriesKind(k) || isCTFTomoSeriesKind(k) || normalizedKind(k) === "setoftomograms";
}

// A Set of FSCs, or a single FSC (e.g. the one of a 3D refinement)
function isSetOfFSCsKind(k?: string) {
  const s = normalizedKind(k);
  return s.includes("setoffsc") || s === "fsc";
}

function isSetOfMetadataKind(k?: string) {
  if (!k) return false;
  const trimmed = k.replace(/\s+/g, "");
  if (!/^SetOf/i.test(trimmed) && !/^RelionSetOf/i.test(trimmed)) return false;
  return (
    !isVolumeKind(k) &&
    !isCoords2dKind(k) &&
    !isCoords3dKind(k) &&
    !isTiltSeriesKind(k) &&
    !isCTFTomoSeriesKind(k) &&
    !isSetOfCTFKind(k) &&
    !isSetOfFSCsKind(k)
  );
}

function toStringSafe(v: unknown): string {
  if (v == null) return "";
  try {
    return String(v);
  } catch {
    return "";
  }
}

function unwrapOutputRaw(raw: any): any {
  if (!raw || typeof raw !== "object") return raw;
  if (raw.pointerClass || raw._class || raw.class || raw.type) return raw;
  const entries = Object.entries(raw);
  if (entries.length === 1 && entries[0][1] && typeof entries[0][1] === "object") return entries[0][1];
  return raw;
}

function buildOutputRef(raw: any): AnalyzeOutputRef {
  const r = unwrapOutputRaw(raw);
  return {
    paramClass: toStringSafe(r?.paramClass),
    value: toStringSafe(r?.value ?? r?._objValue ?? ""),
    info: toStringSafe(r?.info),
  };
}

function AnalyzeOutputDialog({ open, onClose, projectId, protocolId, protocolLabel, protocolStatus, outputName, outputRaw, displayName, metadataFile = null, coords2dSource = null }: AnalyzeOutputDialogProps) {
  const shownName = displayName || outputName;
  const service = useProjectService();
  const statusScope = JSON.stringify([String(projectId), String(protocolId)]);
  const [readStatus, setReadStatus] = useState<{ scope: string; status: string } | null>(null);
  const suppliedStatus = String(protocolStatus ?? "").trim().toLowerCase();
  const badgeStatus = suppliedStatus || (readStatus?.scope === statusScope ? readStatus.status : "");
  useEffect(() => {
    if (!open || suppliedStatus || !service.fetchProtocolDetails) return;
    let cancelled = false;
    void Promise.resolve().then(() => service.fetchProtocolDetails(projectId, protocolId)).then((details) => {
      if (cancelled || String(details?.id) !== String(protocolId)) return;
      setReadStatus({ scope: statusScope, status: String(details.status ?? "").trim().toLowerCase() });
    }).catch(() => {
      // Status is decorative: failed reads leave the badge neutral and do not affect the viewer.
    });
    return () => { cancelled = true; };
  }, [open, suppliedStatus, service, projectId, protocolId, statusScope]);
  // The badge sits on the viewer's header, dark in every theme: solid colours that read on it
  const statusColors: Record<string, { background: string; color: string }> = {
    running: { background: "#f59e0b", color: "#1f2937" },
    scheduled: { background: "#facc15", color: "#1f2937" },
    interactive: { background: "#facc15", color: "#1f2937" },
    finished: { background: "#16a34a", color: "#ffffff" },
    failed: { background: "#dc2626", color: "#ffffff" },
    aborted: { background: "#dc2626", color: "#ffffff" },
    saved: { background: "#2563eb", color: "#ffffff" },
    launched: { background: "#2563eb", color: "#ffffff" },
    new: { background: "#2563eb", color: "#ffffff" },
    root: { background: "#2563eb", color: "#ffffff" },
  };
  const badgeColors = statusColors[badgeStatus] ?? { background: "#4b5563", color: "#ffffff" };
  const protocolBadgeSize = Math.max(32, Math.round(String(protocolId).length * 8.5 + 14));

  const fileInitialTable = metadataFile ? metadataFile.initialTable ?? null : undefined;
  const { theme: appTheme } = useScipionTheme();

  const externalWindowRef =
    useRef<
      Window |
      null
    >(
      null,
    );

  const externalWindowActionRef =
    useRef<
      | "return"
      | "close"
      | null
    >(
      null,
    );

  const [
    externalWindow,
    setExternalWindow,
  ] =
    useState<
      Window |
      null
    >(
      null,
    );


  const viewerContentHost =
    useMemo(
      () => {
        if (
          typeof document ===
          "undefined"
        ) {
          return null;
        }

        const host =
          document.createElement(
            "div",
          );

        host.setAttribute(
          "data-scipion-viewer-host",
          "true",
        );

        host.style.cssText = `
        width: 100%;
        height: 100%;
        min-width: 0;
        min-height: 0;
        flex: 1 1 auto;
        display: flex;
        overflow: hidden;
      `;

        return host;
      },
      [],
    );

  const externalPortalContainer =
    externalWindow &&
      !externalWindow.closed
      ? externalWindow.document.body
      : undefined;


  // Rebuilt when the user changes their text size or density
  const displayPreferences = useDisplayPreferences();
  const muiTheme =
    useMemo(
      () =>
        // The app theme, with the portals of an external window when open.
        createAppTheme(appTheme, {
          ...(externalPortalContainer
            ? {
              components: {
                MuiDialog: {
                  defaultProps: {
                    container:
                      externalPortalContainer,
                  },
                },

                MuiPopover: {
                  defaultProps: {
                    container:
                      externalPortalContainer,
                  },
                },

                MuiMenu: {
                  defaultProps: {
                    container:
                      externalPortalContainer,
                  },
                },

                MuiPopper: {
                  defaultProps: {
                    container:
                      externalPortalContainer,
                  },
                },
              },
            }
            : {}),
        }),
      [
        appTheme,
        externalPortalContainer,
        displayPreferences,
      ],
    );

  const pointerClass = useMemo(() => {
    const r = unwrapOutputRaw(outputRaw);
    return toStringSafe(r?._class || r?.pointerClass || r?.class || r?.type);
  }, [outputRaw]);

  const outputRef = useMemo(() => buildOutputRef(outputRaw), [outputRaw]);
  const projectIdNum = useMemo(() => Number(projectId), [projectId]);
  const protocolIdNum = useMemo(() => Number(protocolId), [protocolId]);

  const handleOpenExternal =
    useCallback(
      () => {
        const existing =
          externalWindowRef.current;

        if (
          existing &&
          !existing.closed
        ) {
          existing.focus();

          return;
        }

        const popup =
          openExternalWindow({
            title:
              `ScipionWeb - ${shownName}`,

            width:
              1400,

            height:
              920,
          });

        if (!popup) {
          toast.error(
            "The browser blocked the external viewer window. Allow pop-ups for ScipionWeb and try again.",
          );

          return;
        }

        externalWindowActionRef.current =
          null;

        externalWindowRef.current =
          popup;

        setExternalWindow(
          popup,
        );
      },
      [
        shownName,
      ],
    );


  const handleExternalWindowClosed =
    useCallback(
      () => {
        const action =
          externalWindowActionRef.current;

        externalWindowActionRef.current =
          null;

        externalWindowRef.current =
          null;

        setExternalWindow(
          null,
        );

        if (
          action ===
          null
        ) {
          onClose();
        }
      },
      [
        onClose,
      ],
    );


  const handleReturnToFloating =
    useCallback(
      () => {
        const popup =
          externalWindowRef.current;

        externalWindowActionRef.current =
          "return";

        externalWindowRef.current =
          null;

        setExternalWindow(
          null,
        );

        if (
          popup &&
          !popup.closed
        ) {
          popup.close();
        }
      },
      [],
    );


  const handleClose =
    useCallback(
      () => {
        const popup =
          externalWindowRef.current;

        externalWindowActionRef.current =
          "close";

        externalWindowRef.current =
          null;

        setExternalWindow(
          null,
        );

        if (
          popup &&
          !popup.closed
        ) {
          popup.close();
        }

        onClose();
      },
      [
        onClose,
      ],
    );


  useEffect(
    () => {
      if (open) {
        return;
      }

      const popup =
        externalWindowRef.current;

      externalWindowRef.current =
        null;

      if (
        popup &&
        !popup.closed
      ) {
        popup.close();
      }

      setExternalWindow(
        null,
      );
    },
    [
      open,
    ],
  );


  useEffect(
    () => {
      return () => {
        const popup =
          externalWindowRef.current;

        externalWindowRef.current =
          null;

        if (
          popup &&
          !popup.closed
        ) {
          popup.close();
        }
      };
    },
    [],
  );

  // A 2D image (e.g. a 2D mask): its only slice, rendered by the server as for a volume's slices
  const singleImage = useMemo<ImagePreviewSource | null>(() => {
    if (!isSingleImageKind(pointerClass) || !service.buildVolumeSliceUrl) return null;
    return {
      title: displayName || outputName,
      path: outputName,
      loadImage: async () => {
        const url = await service.buildVolumeSliceUrl!(projectIdNum, protocolIdNum, outputName, 0, 0,
                                                        { axis: "z", normalize: "minmax" });
        return { url, revoke: () => URL.revokeObjectURL(url) };
      },
    };
  }, [pointerClass, service, projectIdNum, protocolIdNum, outputName, displayName]);

  const body = useMemo(() => {

    if (fileInitialTable !== undefined) {
      return (
        <MetadataViewer projectId={projectIdNum} protocolId={protocolIdNum} outputName={outputName}
          outputClassName={pointerClass || undefined} onClose={onClose} initialTable={fileInitialTable} />
      );
    }

    if (isTomographyIntegratedKind(pointerClass)) {
      return (
        <IntegratedTomographyViewer
          projectId={projectIdNum}
          protocolId={protocolIdNum}
          protocolLabel={protocolLabel}
          outputName={outputName}
          pointerClass={pointerClass}
        />
      );
    }

    if (isVolumeKind(pointerClass)) {
      return <VolumeViewer
        projectId={projectIdNum}
        protocolId={protocolIdNum}
        protocolLabel={protocolLabel}
        outputName={outputName}
        pointerClass={pointerClass} />;
    }

    if (isAtomicModelKind(pointerClass)) {
      return <AtomicModelViewer projectId={projectIdNum} protocolId={protocolIdNum} outputName={outputName} />;
    }

    if (isSetOfCTFKind(pointerClass)) {
      return (
        <CtfViewer
          projectId={projectIdNum}
          protocolId={protocolIdNum}
          outputName={outputName}
        />
      );
    }

    if (isCoords2dKind(pointerClass)) {
      return (
        <Coords2dViewer
          projectId={projectIdNum}
          protocolId={protocolIdNum}
          protocolLabel={protocolLabel}
          outputName={outputName}
          onClose={onClose}
          source={coords2dSource ?? undefined}
          title={displayName}
        />
      );
    }

    if (isSetOfMetadataKind(pointerClass)) {
      return <MetadataViewer projectId={projectIdNum} protocolId={protocolIdNum} outputName={outputName} outputClassName={pointerClass}
        onClose={onClose} showSetViewers />;
    }

    if (isSetOfFSCsKind(pointerClass)) {
      return <FscViewer projectId={projectIdNum} protocolId={protocolIdNum} outputName={outputName} />;
    }

    return (
      <Box sx={{ p: 2 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>No specialized viewer yet for this output type.</Typography>
        <Typography variant="body2" sx={{ color: "text.secondary" }}>
          Output: <strong>{outputName}</strong><br />
          Class: <code>{pointerClass || "(unknown)"}</code><br />
          ParamClass: <code>{outputRef.paramClass || "(unknown)"}</code>
        </Typography>
        {/* Its dedicated viewers (those with a form), when its plugin has them */}
        <Box sx={{ mt: 1.5 }}>
          <ExternalViewersBar projectId={projectIdNum} protocolId={protocolIdNum} outputName={outputName} formViewersOnly />
        </Box>
      </Box>
    );
  }, [pointerClass, outputName, projectIdNum, protocolIdNum, protocolLabel, outputRef.paramClass, onClose, fileInitialTable, coords2dSource, displayName]);


  const protocolSubtitle = (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 align-middle text-[14px]">
      <span className="shrink-0">Protocol:</span>
      <span aria-label={`Protocol ID ${protocolId}`} data-protocol-status={badgeStatus || "unknown"}
            title={badgeStatus ? `Protocol ${protocolId} · ${badgeStatus}` : `Protocol ${protocolId}`}
            className="inline-flex shrink-0 items-center justify-center rounded-full border text-[13.5px] font-bold leading-none tabular-nums"
            style={{ width: protocolBadgeSize, height: protocolBadgeSize,
              backgroundColor: badgeColors.background, color: badgeColors.color,
              borderColor: "rgba(255,255,255,0.35)" }}>
        {String(protocolId)}
      </span>
      <span className="truncate">{String(protocolLabel)}</span>
    </span>
  );

  if (isSingleImageKind(pointerClass)) {
    return open ? <ImagePreviewDialog image={singleImage} onClose={onClose} /> : null;
  }

  return (
    <MuiThemeProvider
      theme={
        muiTheme
      }
    >
      <>
        {open &&
          viewerContentHost
          ? (
            <PersistentContentPortal
              host={
                viewerContentHost
              }
            >
              <Box
                onDoubleClick={(event) => event.stopPropagation()}
                sx={{
                  minWidth:
                    0,

                  minHeight:
                    0,

                  width:
                    "100%",

                  height:
                    "100%",

                  flex:
                    1,

                  display:
                    "flex",

                  overflow:
                    "hidden",

                  bgcolor:
                    "background.paper",
                }}
              >
                <Box
                  sx={{
                    minWidth:
                      0,

                    minHeight:
                      0,

                    flex:
                      1,

                    overflow:
                      "hidden",
                  }}
                >
                  {body}
                </Box>
              </Box>
            </PersistentContentPortal>
          )
          : null}


        {open &&
          externalWindow &&
          !externalWindow.closed &&
          viewerContentHost
          ? (
            <ExternalWindowPortal
              popupWindow={
                externalWindow
              }
              contentHost={
                viewerContentHost
              }
              title={
                `Analyze Result - ${shownName}`
              }
              subtitle={protocolSubtitle}
              badge={
                pointerClass ||
                undefined
              }
              darkMode={
                appTheme ===
                "dark"
              }
              onReturn={
                handleReturnToFloating
              }
              onClose={
                handleClose
              }
              onWindowClosed={
                handleExternalWindowClosed
              }
            />
          )
          : (
            <FloatingWindow
              open={
                open
              }
              onClose={
                handleClose
              }
              ariaLabel={
                `Analyze result ${shownName}`
              }
              closeAriaLabel="Close analyze dialog"
              initialWidth="80vw"
              initialHeight="84vh"
              minWidth={
                760
              }
              minHeight={
                560
              }
              headerActions={
                <button
                  type="button"
                  className="sfw-controlButton"
                  aria-label="Open viewer in external window"
                  title="Open in external window"
                  onClick={
                    handleOpenExternal
                  }
                >
                  <ExternalLink />
                </button>
              }
              title={
                <Box
                  sx={{
                    minWidth:
                      0,

                    display:
                      "flex",

                    flexDirection:
                      "column",

                    gap:
                      0.25,
                  }}
                >
                  <Box
                    sx={{
                      minWidth:
                        0,

                      display:
                        "flex",

                      alignItems:
                        "baseline",

                      gap:
                        1,
                    }}
                  >
                    <Typography
                      variant="subtitle1"
                      sx={{
                        minWidth:
                          0,

                        overflow:
                          "hidden",

                        whiteSpace:
                          "nowrap",

                        textOverflow:
                          "ellipsis",

                        color:
                          "#f3f4f6",

                        fontWeight:
                          600,

                        letterSpacing:
                          0.2,
                      }}
                    >
                      Analyze Result -{" "}
                      {shownName}
                    </Typography>

                    {pointerClass
                      ? (
                        <Chip
                          size="small"
                          label={
                            pointerClass
                          }
                          sx={{
                            height:
                              22,

                            flex:
                              "0 0 auto",

                            color:
                              "#e5e7eb",

                            bgcolor:
                              "rgba(255,255,255,0.08)",

                            border:
                              "1px solid rgba(255,255,255,0.18)",

                            "& .MuiChip-label":
                            {
                              px:
                                1,

                              py:
                                0.25,
                            },
                          }}
                        />
                      )
                      : null}
                  </Box>

                  <Typography
                    variant="caption"
                    sx={{
                      overflow:
                        "hidden",

                      whiteSpace:
                        "nowrap",

                      textOverflow:
                        "ellipsis",

                      color:
                        "rgba(229,231,235,0.78)",
                    }}
                  >
                    {protocolSubtitle}
                  </Typography>
                </Box>
              }
            >
              {viewerContentHost
                ? (
                  <DetachableContentMount
                    host={
                      viewerContentHost
                    }
                  />
                )
                : null}
            </FloatingWindow>
          )}
      </>
    </MuiThemeProvider>
  );
}

export default memo(AnalyzeOutputDialog);
