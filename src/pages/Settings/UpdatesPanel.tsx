// Settings > Updates: which ScipionWeb is installed, whether a newer build is published, updating to it and going
// back. An update runs on the server in a process of its own and stops the API for a while: this page follows it
// (its steps as they go), waits while the server restarts and shows how it ended.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { CheckCircle2, CircleX, History, Info, RefreshCw, Rocket, TriangleAlert } from "lucide-react";
import toast from "react-hot-toast";

import {
  checkForUpdates, getUpdates, getUpdateStatus, startUpdate,
  type UpdateBackup, type UpdatesOverview, type UpdateStatus,
} from "@/api/systemUpdates";
import { SETTINGS_TEXT, SettingRow, SettingsSection, sectionTint } from "./SettingsSection";
import { useSettingsStyles } from "./useSettingsStyles";

const POLL_MS = 1500;
const RESTART_POLL_MS = 3000;
const BUTTON_TEXT = 13.5;

function errorText(error: unknown, fallback: string): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
}

function seconds(value: number | null | undefined): string {
  if (value == null) return "";
  if (value < 60) return `${value < 10 ? value.toFixed(1) : Math.round(value)} s`;
  const minutes = Math.floor(value / 60);
  return `${minutes}m ${String(Math.round(value % 60)).padStart(2, "0")}s`;
}

/** "20261204T154629Z" (as an update keeps it) or an ISO date, shown in the reader's time. */
function when(value: string | null | undefined): string {
  if (!value) return "";
  const compact = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  const date = compact
    ? new Date(Date.UTC(+compact[1], +compact[2] - 1, +compact[3], +compact[4], +compact[5], +compact[6]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

function Note({ children, warning, isDarkMode, color }: {
  children: ReactNode; warning?: boolean; isDarkMode: boolean; color: string;
}) {
  return (
    <Stack direction="row" spacing={1.25} alignItems="flex-start" sx={{
      my: 1, px: 1.75, py: 1.25, borderRadius: 2,
      bgcolor: warning ? (isDarkMode ? "rgba(245,158,11,0.14)" : "rgba(245,158,11,0.10)") : sectionTint(isDarkMode),
    }}>
      <Box sx={{ color: warning ? "#b45309" : color, display: "flex", pt: 0.2 }}>
        {warning ? <TriangleAlert size={17} /> : <Info size={17} />}
      </Box>
      <Typography component="div" sx={{ fontSize: SETTINGS_TEXT.text, lineHeight: 1.5 }}>{children}</Typography>
    </Stack>
  );
}

type Confirm = { action: "update" } | { action: "rollback"; backup: UpdateBackup } | null;

export default function UpdatesPanel() {
  const isDarkMode = useTheme().palette.mode === "dark";
  const { colors, actionButtonSx, saveButtonSx } = useSettingsStyles(isDarkMode);
  const actionSx = { ...actionButtonSx, fontSize: BUTTON_TEXT };
  const primarySx = { ...saveButtonSx, fontSize: BUTTON_TEXT };

  const [overview, setOverview] = useState<UpdatesOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  // Following an update: true from its start until it ended and the API is back
  const [following, setFollowing] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [newWebReady, setNewWebReady] = useState(false);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const loaded = await getUpdates();
      setOverview(loaded);
      // The end just followed stays shown even if the server has no status to give
      setStatus((current) => loaded.status ?? current);
      setError(null);
      if (loaded.status?.state === "running") setFollowing(true);
    } catch (e) {
      setError(errorText(e, "Failed to load the updates"));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // While following: read the status; when the API does not answer the services are restarting
  useEffect(() => {
    if (!following) return undefined;
    let stopped = false;
    const tick = async () => {
      let next = POLL_MS;
      try {
        const answer = await getUpdateStatus();
        setRestarting(false);
        setStatus(answer.status);
        if (answer.status && answer.status.state !== "running") {
          setFollowing(false);
          if (answer.status.state === "done") setNewWebReady(true);
          void load();
          return;
        }
      } catch {
        setRestarting(true);
        next = RESTART_POLL_MS;
      }
      if (!stopped) timer.current = window.setTimeout(tick, next);
    };
    timer.current = window.setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [following, load]);

  const check = async () => {
    setChecking(true);
    try {
      const published = await checkForUpdates();
      setOverview((current) => (current ? { ...current, published } : current));
    } catch (e) {
      toast.error(errorText(e, "The download servers could not be asked"));
    } finally {
      setChecking(false);
    }
  };

  const go = async () => {
    if (!confirm) return;
    setStarting(true);
    try {
      await startUpdate(confirm.action === "update"
        ? { action: "update" }
        : { action: "rollback", backup: confirm.backup.name });
      setConfirm(null);
      setStatus(null);
      setNewWebReady(false);
      setFollowing(true);
    } catch (e) {
      toast.error(errorText(e, "It could not start"));
    } finally {
      setStarting(false);
    }
  };

  if (error && !overview) return <Alert severity="error">{error}</Alert>;
  if (!overview) return <Box sx={{ display: "grid", placeItems: "center", py: 6 }}><CircularProgress size={26} /></Box>;

  const { installed, published, canRun, whyNot, backups } = overview;
  const busy = following || starting;
  const stateText = published?.state === "newer" ? "A newer build is available"
    : published?.state === "current" ? "Up to date" : published ? "Not known" : "";
  const stateColor = published?.state === "newer" ? colors.primary : published?.state === "current" ? "#15803d" : colors.muted;

  return (
    <Stack spacing={2}>
      <SettingsSection icon={<Rocket size={19} />} title="ScipionWeb version" colors={colors} isDarkMode={isDarkMode}
                       subtitle="Update this installation to the newest published build, from here.">
        <SettingRow colors={colors} title="Installed"
                    description={installed.lastUpdateAt
                      ? `Last updated ${when(installed.lastUpdateAt)}.`
                      : "Installed by the installer; not updated since."}
                    control={<Typography sx={{ fontSize: SETTINGS_TEXT.control, fontWeight: 700 }}>{installed.version}</Typography>} />
        <SettingRow colors={colors} title="Published"
                    description={published
                      ? <>{published.summary} <Box component="span" sx={{ color: colors.muted }}>Checked {when(published.checkedAt)}.</Box></>
                      : "Ask the download servers whether a newer build is published (the server also looks twice a day and tells the administrators)."}
                    control={
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        {stateText && <Typography sx={{ fontSize: SETTINGS_TEXT.text, fontWeight: 700, color: stateColor }}>{stateText}</Typography>}
                        <Button sx={actionSx} disabled={checking} onClick={check}
                                startIcon={checking ? <CircularProgress size={14} /> : <RefreshCw size={15} />}>
                          Check now
                        </Button>
                      </Stack>
                    } />
        <SettingRow colors={colors} title="Update now"
                    description={published?.state === "current"
                      ? "The installed build is the newest one: there is nothing to update."
                      : "Backs up the installation, checks everything it needs, then stops the services for a minute or two, installs the new build and starts them again. This page follows it."}
                    control={
                      <Button sx={primarySx} disabled={!canRun || busy || published?.state === "current"}
                              onClick={() => setConfirm({ action: "update" })}
                              startIcon={<Rocket size={15} />}>
                        Update now
                      </Button>
                    } />
        {!canRun && <Box sx={{ pb: 2 }}><Note warning isDarkMode={isDarkMode} color={colors.primary}>{whyNot}</Note></Box>}
      </SettingsSection>

      {(following || status) && (
        <ProgressSection status={status} following={following} restarting={restarting} newWebReady={newWebReady}
                         colors={colors} isDarkMode={isDarkMode} actionSx={actionSx} />
      )}

      <SettingsSection icon={<History size={19} />} title="Go back" colors={colors} isDarkMode={isDarkMode}
                       subtitle="Every update keeps a backup of what it replaced. Going back puts it in place again (the database stays as it is) and backs up the current state first.">
        {backups.length === 0
          ? <Typography sx={{ fontSize: SETTINGS_TEXT.text, color: colors.muted, py: 2 }}>No backups yet: an update makes one before changing anything.</Typography>
          : backups.map((backup) => (
            <SettingRow key={backup.name} colors={colors} title={backup.when}
                        description={`${backup.madeBy === "update" ? "Before an update" : "Before a rollback (going back to it undoes that rollback)"} · ${backup.contents}`}
                        control={
                          <Button sx={actionSx} disabled={!canRun || busy}
                                  onClick={() => setConfirm({ action: "rollback", backup })}>
                            Go back to this
                          </Button>
                        } />
          ))}
      </SettingsSection>

      <Dialog open={confirm !== null} onClose={() => !starting && setConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontSize: SETTINGS_TEXT.sectionTitle, fontWeight: 800 }}>
          {confirm?.action === "rollback" ? "Go back to this backup?" : "Update ScipionWeb now?"}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: SETTINGS_TEXT.text, lineHeight: 1.55 }}>
            {confirm?.action === "rollback"
              ? `The installation goes back to the backup of ${confirm.backup.when} (${confirm.backup.contents}). `
              : "The newest published build is installed. "}
            The services stop for a minute or two: everyone using ScipionWeb sees it stop and come back. The current
            state is backed up first, so this can be undone.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button sx={actionSx} disabled={starting} onClick={() => setConfirm(null)}>Cancel</Button>
          <Button sx={primarySx} disabled={starting} onClick={go}
                  startIcon={starting ? <CircularProgress size={14} /> : undefined}>
            {confirm?.action === "rollback" ? "Go back" : "Update"}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

function ProgressSection({ status, following, restarting, newWebReady, colors, isDarkMode, actionSx }: {
  status: UpdateStatus | null; following: boolean; restarting: boolean; newWebReady: boolean;
  colors: ReturnType<typeof useSettingsStyles>["colors"]; isDarkMode: boolean; actionSx: object;
}) {
  const title = status?.outcome || status?.title || "Starting…";
  const icon = status?.state === "done" ? <CheckCircle2 size={19} />
    : status?.state === "failed" || status?.state === "interrupted" ? <CircleX size={19} /> : <CircularProgress size={17} />;
  return (
    <SettingsSection plain icon={icon} title={title} colors={colors} isDarkMode={isDarkMode}
                     subtitle={status ? `Started ${when(status.startedAt)}${status.state !== "running" ? `, took ${seconds(status.elapsed)}` : ""}.` : undefined}>
      <Stack spacing={0.75}>
        {(status?.steps ?? []).map((step) => (
          <Stack key={step.number} direction="row" spacing={1.25} alignItems="center">
            <Box sx={{ color: step.failed ? "#dc2626" : "#16a34a", display: "flex" }}>
              {step.failed ? <CircleX size={16} /> : <CheckCircle2 size={16} />}
            </Box>
            <Typography sx={{ fontSize: SETTINGS_TEXT.text, flex: 1, color: step.failed ? "#dc2626" : colors.text }}>
              {step.title}
            </Typography>
            <Typography sx={{ fontSize: SETTINGS_TEXT.text, color: colors.muted }}>{seconds(step.seconds)}</Typography>
          </Stack>
        ))}
        {status?.current && status.state === "running" && (
          <Box>
            <Stack direction="row" spacing={1.25} alignItems="center">
              <CircularProgress size={14} />
              <Typography sx={{ fontSize: SETTINGS_TEXT.text, fontWeight: 700, flex: 1 }}>{status.current.title}</Typography>
              <Typography sx={{ fontSize: SETTINGS_TEXT.text, color: colors.muted }}>{seconds(status.current.elapsed)}</Typography>
            </Stack>
            {status.current.lastLine && (
              <Typography sx={{ fontSize: SETTINGS_TEXT.text, color: colors.muted, pl: 3.25, overflow: "hidden",
                                textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {status.current.lastLine}
              </Typography>
            )}
          </Box>
        )}
        {following && restarting && (
          <Note isDarkMode={isDarkMode} color={colors.primary}>
            The server is restarting: this page reconnects by itself and shows how it ended.
          </Note>
        )}
        {following && !status && !restarting && (
          <Typography sx={{ fontSize: SETTINGS_TEXT.text, color: colors.muted }}>Starting…</Typography>
        )}
        {status?.state === "done" && status.results.length > 0 && (
          <Box component="dl" sx={{ display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: 2, rowGap: 0.5,
                                    m: 0, mt: 1, fontSize: SETTINGS_TEXT.text }}>
            {status.results.map(([key, value]) => (
              <Box key={key} sx={{ display: "contents" }}>
                <Box component="dt" sx={{ fontWeight: 700 }}>{key}</Box>
                <Box component="dd" sx={{ m: 0, wordBreak: "break-all", color: colors.muted }}>{value}</Box>
              </Box>
            ))}
          </Box>
        )}
        {newWebReady && (
          <Note isDarkMode={isDarkMode} color={colors.primary}>
            <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
              <span>The new version is in place. Reload the page to use it.</span>
              <Button sx={actionSx} onClick={() => window.location.reload()}>Reload</Button>
            </Stack>
          </Note>
        )}
        {(status?.state === "failed" || status?.state === "interrupted") && (
          <Alert severity="error" sx={{ mt: 1, fontSize: SETTINGS_TEXT.text }}>
            <Typography sx={{ fontSize: SETTINGS_TEXT.text, whiteSpace: "pre-wrap" }}>
              {status.state === "interrupted" ? "It stopped before ending (its process is gone)." : status.error}
            </Typography>
            {status.tail.length > 0 && (
              <Box component="pre" sx={{ mt: 1, mb: 0, fontSize: 13.5, whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto" }}>
                {status.tail.join("\n")}
              </Box>
            )}
          </Alert>
        )}
        {status && status.state !== "running" && (
          <Typography sx={{ fontSize: SETTINGS_TEXT.text, color: colors.muted, wordBreak: "break-all" }}>
            Full log on the server: {status.logPath}
          </Typography>
        )}
      </Stack>
    </SettingsSection>
  );
}
