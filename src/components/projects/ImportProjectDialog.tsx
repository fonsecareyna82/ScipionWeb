import { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Typography,
  alpha,
  useTheme,
  LinearProgress,
} from "@mui/material";
import { FolderOpen, X } from "lucide-react";
import toast from "react-hot-toast";

import RemoteFileDialog, {
  RemoteEntry,
  RemotePreview,
} from "@/components/files/RemoteFileDialog";
import type { ImportProjectPayload, ProjectImportProgress } from "@/services/ProjectService";
import { fetchProjectImportProgress, stopProjectImport } from "@/api/projects";

type ResolveBrowserPathsResult = {
  rootAbs?: string;
  startPath?: string;
};

type ImportProjectDialogProps = {
  open: boolean;
  onClose: () => void;
  onImport: (payload: ImportProjectPayload) => Promise<void> | void;

  resolveBrowserPaths: () => Promise<ResolveBrowserPathsResult>;
  listRemoteDirectory: (relPath: string) => Promise<RemoteEntry[]>;
  previewRemoteEntry?: (relPath: string) => Promise<RemotePreview | null>;
  buildDownloadUrl?: (relPath: string, inline?: boolean) => string;
  getDownloadLink?: (relPath: string) => Promise<string>;

  title?: string;
};

function extractErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim()) {
    return error.trim();
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;

    const readStringArray = (input: unknown): string | null => {
      if (!Array.isArray(input)) return null;

      const parts = input
        .map((item) => String(item ?? "").trim())
        .filter((item) => item.length > 0);

      return parts.length ? parts.join("\n") : null;
    };

    const directDetail =
      typeof value.detail === "string" && value.detail.trim()
        ? value.detail.trim()
        : readStringArray(value.detail);

    if (directDetail) {
      return directDetail;
    }

    const directErrors = readStringArray(value.errors);
    if (directErrors) {
      return directErrors;
    }

    if (typeof value.message === "string" && value.message.trim()) {
      return value.message.trim();
    }

    if (value.data && typeof value.data === "object") {
      const nested = value.data as Record<string, unknown>;

      const nestedDetail =
        typeof nested.detail === "string" && nested.detail.trim()
          ? nested.detail.trim()
          : readStringArray(nested.detail);

      if (nestedDetail) {
        return nestedDetail;
      }

      const nestedErrors = readStringArray(nested.errors);
      if (nestedErrors) {
        return nestedErrors;
      }

      if (typeof nested.message === "string" && nested.message.trim()) {
        return nested.message.trim();
      }
    }
  }

  return "Failed to import project";
}

const POLL_MS = 1000;

const STEP_TEXT: Record<string, string> = {
  starting: "Starting…",
  checking: "Checking the project…",
  counting: "Counting its files…",
  copying: "Copying its files into ScipionWeb",
  reading: "Reading its protocols",
  finishing: "Finishing…",
  stopped: "Stopping the import…",
};
// The steps with a size, numbered for the user
const STEP_NUMBER: Record<string, number> = { counting: 1, copying: 1, reading: 2, finishing: 3 };

function formatSize(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatLeft(seconds: number): string {
  if (seconds < 60) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `about ${minutes} min left`;
  const hours = Math.floor(minutes / 60);
  return `about ${hours} h ${minutes % 60} min left`;
}

/** What the window says of the import: the step, how much of it is done (0-100, null when unknown) and the
 *  time left, from the speed so far in that step. */
export function describeImportProgress(progress: ProjectImportProgress | null): {
  text: string; detail: string; percent: number | null } {
  if (!progress) return { text: STEP_TEXT.starting, detail: "", percent: null };
  const text = STEP_TEXT[progress.step] ?? STEP_TEXT.starting;
  const number = STEP_NUMBER[progress.step];
  const stepLabel = number ? `Step ${number} of 3 · ` : "";
  if (!progress.total || progress.total <= 0) return { text, detail: stepLabel.replace(/ · $/, ""), percent: null };
  const done = Math.min(progress.done, progress.total);
  const percent = Math.round((done / progress.total) * 100);
  const amount = progress.unit === "bytes" ? `${formatSize(done)} of ${formatSize(progress.total)}`
    : `${done} of ${progress.total}`;
  let left = "";
  const elapsed = (progress.updatedAt ?? 0) - (progress.stepStartedAt ?? 0);
  if (done > 0 && elapsed > 2 && done < progress.total) {
    left = ` · ${formatLeft(((progress.total - done) * elapsed) / done)}`;
  }
  return { text, detail: `${stepLabel}${amount} (${percent} %)${left}`, percent };
}

export default function ImportProjectDialog({
  open,
  onClose,
  onImport,
  resolveBrowserPaths,
  listRemoteDirectory,
  previewRemoteEntry,
  buildDownloadUrl,
  getDownloadLink,
  title = "Import project",
}: ImportProjectDialogProps) {
  const theme = useTheme();

  const [projectLocation, setProjectLocation] = useState("");
  const [projectName, setProjectName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<ProjectImportProgress | null>(null);
  // The import going on (its id), and the stop: asked to confirm, then asked to the server
  const importIdRef = useRef("");
  const stoppingRef = useRef(false);
  const [stop, setStop] = useState<"" | "confirm" | "stopping">("");
  const [openBrowser, setOpenBrowser] = useState(false);
  const [browserDialogKey, setBrowserDialogKey] = useState(0);
  const browserRootAbsRef = useRef("");

  const normalizePosixPath = (path: string) =>
    String(path || "").replace(/\\/g, "/").replace(/\/+/g, "/").trim();

  const isAbsolutePath = (path: string) => {
    const normalized = normalizePosixPath(path);
    return normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized);
  };

  const buildAbsoluteProjectLocation = (pickedPath: string, entry?: RemoteEntry) => {
    const entryAbsPath = normalizePosixPath(entry?.absPath || "");
    if (entryAbsPath && isAbsolutePath(entryAbsPath)) {
      return entryAbsPath;
    }

    const normalizedPickedPath = normalizePosixPath(pickedPath || "");
    if (normalizedPickedPath && isAbsolutePath(normalizedPickedPath)) {
      return normalizedPickedPath;
    }

    const rootAbs = normalizePosixPath(browserRootAbsRef.current || "").replace(/\/+$/g, "");
    if (!rootAbs) {
      return normalizedPickedPath;
    }

    const relPath = normalizedPickedPath.replace(/^\/+/, "");
    return relPath ? `${rootAbs}/${relPath}` : rootAbs;
  };

  const handleResolveBrowserPaths = async () => {
    const resolved = await resolveBrowserPaths();
    browserRootAbsRef.current = normalizePosixPath(resolved?.rootAbs || "");
    return resolved;
  };

  const textFieldSx = {
    "& .MuiOutlinedInput-root": {
      borderRadius: 1,
      backgroundColor: "color-mix(in srgb, var(--app-n-0) 96%, transparent)",
      color: theme.palette.text.primary,
      transition: "background-color 0.15s ease, border-color 0.15s ease",

      "& fieldset": {
        borderColor: alpha(theme.palette.text.primary, 0.22),
      },

      "&:hover fieldset": {
        borderColor: alpha(theme.palette.text.primary, 0.36),
      },

      "&.Mui-focused fieldset": {
        borderColor: theme.palette.primary.main,
      },
    },

    "& .MuiInputBase-input": {
      color: theme.palette.text.primary,

      "&::placeholder": {
        color: alpha(theme.palette.text.primary, 0.46),
        opacity: 1,
      },
    },

    ".dark & .MuiOutlinedInput-root": {
      backgroundColor: "rgba(15, 23, 42, 0.72)",
      color: "#e5e7eb",

      "& fieldset": {
        borderColor: "rgba(148, 163, 184, 0.34)",
      },

      "&:hover fieldset": {
        borderColor: "rgba(148, 163, 184, 0.52)",
      },

      "&.Mui-focused fieldset": {
        borderColor: "#60a5fa",
      },
    },

    ".dark & .MuiInputBase-input": {
      color: "#e5e7eb",
    },

    ".dark & .MuiInputBase-input::placeholder": {
      color: "var(--app-n-400)",
      opacity: 1,
    },

    ".dark & .MuiInputBase-input.Mui-disabled": {
      WebkitTextFillColor: "rgba(226, 232, 240, 0.46)",
    },

    ".dark & .MuiOutlinedInput-root.Mui-disabled": {
      backgroundColor: "rgba(15, 23, 42, 0.42)",
    },
  };

  useEffect(() => {
    if (!open) return;

    browserRootAbsRef.current = "";
    setProjectLocation("");
    setProjectName("");
    setSubmitting(false);
    setOpenBrowser(false);
  }, [open]);

  const handleImport = async () => {
    const trimmedLocation = projectLocation.trim();
    if (!trimmedLocation) return;

    setSubmitting(true);
    setProgress(null);
    // Asked every second while the import runs, to show how far it has gone
    const importId = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    importIdRef.current = importId;
    setStop("");
    let polling = true;
    const poll = async () => {
      while (polling) {
        try {
          const state = await fetchProjectImportProgress(importId);
          if (polling && state) setProgress(state);
        } catch {
          // The import itself says if something went wrong
        }
        await new Promise((resolve) => window.setTimeout(resolve, POLL_MS));
      }
    };
    void poll();

    try {
      await onImport({
        projectLocation: trimmedLocation,
        projectName: projectName.trim() || undefined,
        importId,
      });

      onClose();
    } catch (error: unknown) {
      if (stoppingRef.current) {
        toast.success("The import was stopped: what it had copied is being removed.");
        onClose();
      } else {
        toast.error(extractErrorMessage(error));
      }
    } finally {
      polling = false;
      stoppingRef.current = false;
      importIdRef.current = "";
      setStop("");
      setSubmitting(false);
      setProgress(null);
    }
  };
  const handleStop = async () => {
    if (!importIdRef.current) return;
    setStop("stopping");
    stoppingRef.current = true;
    try {
      await stopProjectImport(importIdRef.current);
    } catch (error: unknown) {
      // It may have just ended: it says so itself
      stoppingRef.current = false;
      setStop("");
      toast.error(extractErrorMessage(error));
    }
  };
  const shown = describeImportProgress(progress);

  return (
    <>
      <Dialog
        open={open}
        onClose={submitting || openBrowser ? undefined : onClose}
        maxWidth="sm"
        fullWidth
        disableEnforceFocus
        disableAutoFocus
        disableRestoreFocus
        PaperProps={{
          sx: {
            borderRadius: 4,
            overflow: "hidden",
            border: `1px solid ${alpha(theme.palette.divider, 0.9)}`,
          },
        }}
      >
        <DialogTitle
          sx={{
            px: 2.5,
            py: 1.5,
            backgroundColor: "#333d49",
            borderBottom: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <Stack
            direction="row"
            alignItems="center"
            justifyContent="space-between"
            spacing={2}
          >
            <Typography
              variant="subtitle1"
              sx={{
                color: "#ffffff",
                fontWeight: 700,
                letterSpacing: 0.1,
              }}
            >
              {title}
            </Typography>

            <IconButton
              onClick={onClose}
              size="small"
              disabled={submitting}
              sx={{
                color: "#ffffff",
                border: "1px solid rgba(255,255,255,0.14)",
                backgroundColor: "rgba(255,255,255,0.06)",
                "&:hover": {
                  backgroundColor: "rgba(255,255,255,0.12)",
                },
              }}
            >
              <X size={16} />
            </IconButton>
          </Stack>
        </DialogTitle>

        <DialogContent sx={{ px: 2.5, py: 2.25 }}>
          <Stack spacing={2}>
            <Box>
              <Typography
                variant="body2"
                sx={{
                  mb: 0.75,
                  mt: 2,
                  fontWeight: 600,
                  color: theme.palette.text.primary,
                }}
              >
                Project location
              </Typography>

              <Stack direction="row" spacing={1}>
                <TextField
                  fullWidth
                  size="small"
                  value={projectLocation}
                  onChange={(e) => setProjectLocation(e.target.value)}
                  placeholder="/path/to/project"
                  disabled={submitting}
                  sx={textFieldSx}
                />

                <IconButton
                  aria-label="Browse project location"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setBrowserDialogKey((key) => key + 1);
                    setOpenBrowser(true);
                  }}
                  disabled={submitting}
                  sx={{
                    border: `1px solid ${alpha(
                      theme.palette.text.primary,
                      0.16,
                    )}`,
                    borderRadius: 1,
                  }}
                >
                  <FolderOpen size={18} />
                </IconButton>
              </Stack>
            </Box>

            <Box
              sx={{
                px: 1.5,
                py: 1.25,
                borderRadius: 1,
                backgroundColor: alpha(theme.palette.primary.main, 0.06),
                border: `1px solid ${alpha(theme.palette.primary.main, 0.18)}`,
              }}
            >
              <Typography
                variant="body2"
                sx={{
                  color: theme.palette.text.secondary,
                  lineHeight: 1.5,
                }}
              >
                <strong>Only for projects made with the desktop Scipion</strong> (the folder that holds its{" "}
                <code>project.sqlite</code>). A ScipionWeb project needs no import: it is already here, and it is
                shared from its menu.
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  mt: 0.75,
                  color: theme.palette.text.secondary,
                  lineHeight: 1.5,
                }}
              >
                The project will be copied into the ScipionWeb workspace.
                The original project will not be modified.
              </Typography>
            </Box>

            <Box>
              <Typography
                variant="body2"
                sx={{
                  mb: 0.75,
                  fontWeight: 600,
                  color: theme.palette.text.primary,
                }}
              >
                Project name (Optional)
              </Typography>

              <TextField
                fullWidth
                size="small"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Imported project name"
                disabled={submitting}
                sx={textFieldSx}
              />
            </Box>

            {submitting && (
              <Box data-testid="import-progress" aria-live="polite">
                <Typography sx={{ fontSize: 14.5, fontWeight: 700, color: "text.primary" }}>{shown.text}</Typography>
                <LinearProgress
                  variant={shown.percent === null ? "indeterminate" : "determinate"}
                  value={shown.percent ?? 0}
                  sx={{ mt: 1, height: 8, borderRadius: 4 }}
                />
                {shown.detail && stop !== "stopping" && (
                  <Typography sx={{ mt: 0.75, fontSize: 13.5, color: "text.secondary" }}>{shown.detail}</Typography>
                )}
                {stop === "stopping" ? (
                  <Typography sx={{ mt: 1, fontSize: 14, fontWeight: 600, color: "warning.main" }}>
                    Stopping the import and removing what it copied…
                  </Typography>
                ) : stop === "confirm" ? (
                  <Box sx={{ mt: 1.25, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1 }}>
                    <Typography sx={{ fontSize: 14, color: "text.primary" }}>
                      Stop it? What it has copied is removed; the original project stays as it is.
                    </Typography>
                    <Button size="small" variant="contained" color="error" onClick={() => void handleStop()}
                            sx={{ textTransform: "none", fontWeight: 700, fontSize: 14, boxShadow: "none" }}>
                      Yes, stop it
                    </Button>
                    <Button size="small" variant="outlined" onClick={() => setStop("")}
                            sx={{ textTransform: "none", fontWeight: 700, fontSize: 14 }}>
                      Go on
                    </Button>
                  </Box>
                ) : (
                  <Button size="small" variant="outlined" color="error" onClick={() => setStop("confirm")}
                          sx={{ mt: 1.25, textTransform: "none", fontWeight: 700, fontSize: 14 }}>
                    Stop the import
                  </Button>
                )}
              </Box>
            )}
          </Stack>
        </DialogContent>

        <DialogActions
          sx={{
            px: 2.5,
            py: 1.75,
            borderTop: `1px solid ${alpha(theme.palette.divider, 0.9)}`,
            justifyContent: "flex-end",
            gap: 1,
          }}
        >
          <Button
            onClick={onClose}
            variant="outlined"
            disabled={submitting}
            sx={{
              minWidth: 100,
              textTransform: "none",
              fontWeight: 700,
              borderRadius: 3,
            }}
          >
            Cancel
          </Button>
          <Button
            onClick={handleImport}
            variant="contained"
            color="info"
            disabled={submitting || !projectLocation.trim()}
            sx={{
              minWidth: 100,
              textTransform: "none",
              fontWeight: 700,
              boxShadow: "none",
              borderRadius: 3,
            }}
          >
            {submitting ? "Importing..." : "Import"}
          </Button>
        </DialogActions>
      </Dialog>

      {openBrowser && (
        <RemoteFileDialog
          key={browserDialogKey}
          open={openBrowser}
          onClose={() => setOpenBrowser(false)}
          title="Select project location"
          resolveBrowserPaths={handleResolveBrowserPaths}
          listRemoteDirectory={listRemoteDirectory}
          previewRemoteEntry={previewRemoteEntry}
          buildDownloadUrl={buildDownloadUrl}
          getDownloadLink={getDownloadLink}
          onPick={(pickedPath, entry) => {
            setProjectLocation(buildAbsoluteProjectLocation(pickedPath, entry));
            setOpenBrowser(false);
          }}
        />
      )}
    </>
  );
}
