import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
    Alert, Box, Button, Card, CardContent, Chip, CircularProgress, LinearProgress, Paper, Stack, Typography,
} from "@mui/material";
import { useTheme } from "@mui/material/styles";
import { SectionHeader } from "./SettingsSection";
import { Activity, Cpu, HardDrive, MemoryStick, RefreshCw, Server } from "lucide-react";

import { formatBytes } from "@/components/projects/ProjectOverviewPanel";
import {
    getResources, type GpuUse, type Machine, type MachineGpu, type Queue, type QueueJob, type QueueNode, type ResourceRun,
    type Resources,
} from "@/api/resources";
import { formatHours } from "@/api/usage";
import type { InstanceResources } from "@/services/ProjectService";
import { useFacilityStyles, FACILITY_TEXT } from "@/pages/Facility/facilityStyles";

const REFRESH_MS = 10_000;

type Colors = ReturnType<typeof useFacilityStyles>["colors"];

function percent(part: number | null | undefined, whole: number | null | undefined): number | null {
    return part != null && whole ? Math.max(0, Math.min(100, (part / whole) * 100)) : null;
}

function barColor(value: number | null): "primary" | "warning" | "error" {
    if (value == null) return "primary";
    return value >= 90 ? "error" : value >= 75 ? "warning" : "primary";
}

/** How long ago, for a run or a wait. */
export function since(iso: string | null | undefined, now: number = Date.now()): string {
    if (!iso) return "";
    const hours = Math.max(0, now - new Date(iso).getTime()) / 3_600_000;
    return `for ${formatHours(hours)}`;
}

/** What a run is, as the user may see it. */
export function runTitle(run: ResourceRun): string {
    if (run.protocolClassName === undefined && !run.mine) return "Another user";
    const what = run.protocolLabel || run.protocolClassName || "A protocol";
    const where = run.projectName ? ` in ${run.projectName}` : "";
    return run.mine ? `Your ${what}${where}` : `${run.userName ?? "A user"}: ${what}${where}`;
}

function useLine(use: GpuUse, seeAll: boolean): string {
    if (use.kind === "other") {
        return `A program outside the projects${seeAll && use.pid ? ` (process ${use.pid})` : ""}`;
    }
    const title = runTitle(use.run);
    return use.kind === "reserved" ? `${title} · given, not used now` : title;
}

function Meter({ label, value, text, colors }: { label: string; value: number | null; text: string; colors: Colors }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" justifyContent="space-between" spacing={1}>
                <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted }}>{label}</Typography>
                <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.text, whiteSpace: "nowrap" }}>{text}</Typography>
            </Stack>
            <LinearProgress variant="determinate" value={value ?? 0} color={barColor(value)}
                            sx={{ height: 6, borderRadius: 3, mt: 0.4 }} />
        </Box>
    );
}

const STATE_LABEL = { free: "Free", busy: "In use", reserved: "Given, idle" } as const;
const STATE_COLOR = { free: "success", busy: "primary", reserved: "warning" } as const;

function GpuCard({ gpu, seeAll, colors }: { gpu: MachineGpu; seeAll: boolean; colors: Colors }) {
    const memory = percent(gpu.memoryUsedBytes, gpu.memoryTotalBytes);
    return (
        <Box data-testid={`gpu-${gpu.index}`}
             sx={{ p: 1.5, border: `1px solid ${colors.border}`, borderRadius: 2, minWidth: 0 }}>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                <Typography sx={{ fontSize: FACILITY_TEXT.itemTitle, fontWeight: 700, color: colors.text }}>
                    GPU {gpu.index}
                </Typography>
                <Typography noWrap sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted, flex: 1, minWidth: 0 }}>
                    {gpu.name ?? ""}
                </Typography>
                <Chip size="small" variant="outlined" color={STATE_COLOR[gpu.state]} label={STATE_LABEL[gpu.state]}
                      sx={{ fontSize: FACILITY_TEXT.badge }} />
            </Stack>
            <Stack spacing={0.9}>
                <Meter label="Busy" value={gpu.busy} text={gpu.busy != null ? `${Math.round(gpu.busy)} %` : "—"}
                       colors={colors} />
                <Meter label="Memory" value={memory} colors={colors}
                       text={`${formatBytes(gpu.memoryUsedBytes)} of ${formatBytes(gpu.memoryTotalBytes)}`} />
                {gpu.temperature != null && (
                    <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted }}>
                        {Math.round(gpu.temperature)} °C
                    </Typography>
                )}
                {gpu.uses.map((use, position) => (
                    <Typography key={position} sx={{ fontSize: FACILITY_TEXT.itemLine, color: colors.text }}>
                        {useLine(use, seeAll)}
                        {use.kind !== "reserved" && use.memoryBytes > 0 && (
                            <Box component="span" sx={{ color: colors.muted }}> · {formatBytes(use.memoryBytes)}</Box>
                        )}
                    </Typography>
                ))}
            </Stack>
        </Box>
    );
}

/** What does not change on the server ScipionWeb runs on: processor, cores, system, scheduler. */
export function serverFacts(server: InstanceResources): string[] {
    const cores = server.physicalCores || server.logicalCores
        ? `${server.physicalCores ?? "?"} cores · ${server.logicalCores ?? "?"} threads` : "";
    return [server.cpuModel, cores, [server.operatingSystem, server.architecture].filter(Boolean).join(" "),
            server.schedulerName ? `Scheduler: ${server.schedulerName}` : ""].filter(Boolean);
}

function isServer(machine: Machine, server: InstanceResources | null | undefined): boolean {
    if (!server) return false;
    const short = (name: string | null | undefined) => String(name ?? "").split(".")[0].toLowerCase();
    return Boolean(machine.hostname) && [server.hostname, server.fqdn].some((name) => short(name) === short(machine.hostname));
}

function MachineHeader({ name, runs, facts, main, colors }: {
    name: string; runs: number | null; facts: string[]; main: boolean; colors: Colors;
}) {
    return (
        <Box sx={{ mb: 1.5 }}>
            <Stack direction="row" alignItems="center" spacing={1.25} flexWrap="wrap" useFlexGap>
                <Typography sx={{ fontSize: 18, fontWeight: 800 }}>{name}</Typography>
                {main && <Chip size="small" label="ScipionWeb server" sx={{ fontSize: 13 }} />}
                {runs != null && (
                    <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted }}>
                        {runs} {runs === 1 ? "run" : "runs"} now
                    </Typography>
                )}
            </Stack>
            {facts.length > 0 && (
                <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted, mt: 0.25 }}>
                    {facts.join(" · ")}
                </Typography>
            )}
        </Box>
    );
}

function MachineCard({ machine, seeAll, colors, server }: {
    machine: Machine; seeAll: boolean; colors: Colors; server?: InstanceResources | null;
}) {
    const main = isServer(machine, server);
    const load = percent(machine.load1, machine.cpuCount);
    const memoryUsed = machine.memoryTotalBytes != null && machine.memoryAvailableBytes != null
        ? machine.memoryTotalBytes - machine.memoryAvailableBytes : null;
    return (
        <Paper variant="outlined" data-testid={`machine-${machine.hostname}`}
               sx={{ p: 2, borderRadius: 2, bgcolor: "transparent", borderColor: colors.border, color: colors.text }}>
            <MachineHeader name={machine.hostname} runs={machine.runs} main={main}
                           facts={main && server ? serverFacts(server) : []} colors={colors} />
            {machine.error ? (
                <Alert severity="warning">This machine could not tell what it has in use.</Alert>
            ) : (
                <Stack spacing={1.75}>
                    <Box sx={{ display: "grid", gap: 2, gridTemplateColumns: { xs: "1fr", md: "repeat(3, 1fr)" } }}>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <Cpu size={18} style={{ marginTop: 2, flexShrink: 0 }} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Meter label={`Processors (${machine.cpuCount ?? "?"})`} value={load} colors={colors}
                                       text={load != null ? `${Math.round(load)} % busy` : "—"} />
                            </Box>
                        </Stack>
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                            <MemoryStick size={18} style={{ marginTop: 2, flexShrink: 0 }} />
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                <Meter label="Memory" value={percent(memoryUsed, machine.memoryTotalBytes)} colors={colors}
                                       text={`${formatBytes(memoryUsed)} of ${formatBytes(machine.memoryTotalBytes)}`} />
                            </Box>
                        </Stack>
                        {machine.disks.map((disk) => (
                            <Stack key={disk.label} direction="row" spacing={1} alignItems="flex-start">
                                <HardDrive size={18} style={{ marginTop: 2, flexShrink: 0 }} />
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Meter label={disk.label === "scratch" ? "Scratch disk" : "Projects disk"}
                                           value={percent(disk.totalBytes - disk.freeBytes, disk.totalBytes)}
                                           text={`${formatBytes(disk.freeBytes)} free`} colors={colors} />
                                </Box>
                            </Stack>
                        ))}
                    </Box>
                    {machine.gpuError && <Alert severity="warning">The GPUs of this machine could not be read.</Alert>}
                    {machine.gpus.length > 0 && (
                        <Box sx={{ display: "grid", gap: 1.5,
                                   gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" } }}>
                            {machine.gpus.map((gpu) => (
                                <GpuCard key={gpu.index} gpu={gpu} seeAll={seeAll} colors={colors} />
                            ))}
                        </Box>
                    )}
                    {!machine.gpuError && machine.gpus.length === 0 && (
                        <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted }}>No GPUs.</Typography>
                    )}
                </Stack>
            )}
        </Paper>
    );
}

/** How a node of the queue is, in words and color. */
export function nodeState(node: QueueNode): { label: string; color: "success" | "primary" | "warning" | "error" } {
    const state = node.state.toLowerCase();
    if (/down|drain|fail|maint|reserved|not_responding|unknown/.test(state)) return { label: "Not available", color: "error" };
    if (state.startsWith("alloc")) return { label: "Full", color: "warning" };
    if (state.startsWith("mix")) return { label: "Partly in use", color: "primary" };
    return { label: "Free", color: "success" };
}

/** What a job of the queue is, as the user may see it. */
export function jobTitle(job: QueueJob): string {
    const what = job.protocolLabel || job.protocolClassName || "A protocol";
    const where = job.projectName ? ` in ${job.projectName}` : "";
    return job.mine ? `Your ${what}${where}` : `${job.userName}: ${what}${where}`;
}

/** Where and how a job of the queue is. */
export function jobLine(job: QueueJob, now: number = Date.now()): string {
    const gpus = Object.entries(job.gpuIndexes ?? {});
    const gpuText = gpus.length
        ? gpus.map(([node, indexes]) => `GPU${indexes.length === 1 ? "" : "s"} ${indexes.join(", ")}${gpus.length > 1 ? ` on ${node}` : ""}`).join(" · ")
        : job.gpus ? `${job.gpus} GPU${job.gpus === 1 ? "" : "s"}` : null;
    const partition = job.partition ? `partition ${job.partition}` : null;
    if (job.state === "running") {
        return [`On ${job.nodes ?? "a node"}`, gpuText, partition, `job ${job.id}`, since(job.startedAt, now)]
            .filter(Boolean).join(" · ");
    }
    const waits = job.reason ? `Waiting: ${job.reason}` : "Waiting";
    return [waits, gpuText, partition, `job ${job.id}`, since(job.submittedAt, now)].filter(Boolean).join(" · ");
}

function QueueNodeCard({ node, colors }: { node: QueueNode; colors: Colors }) {
    const state = nodeState(node);
    return (
        <Box data-testid={`queue-node-${node.name}`}
             sx={{ p: 1.5, border: `1px solid ${colors.border}`, borderRadius: 2, minWidth: 0 }}>
            <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }}>
                <Server size={16} style={{ flexShrink: 0 }} />
                <Typography sx={{ fontSize: FACILITY_TEXT.itemTitle, fontWeight: 700, color: colors.text }}>
                    {node.name}
                </Typography>
                <Typography noWrap sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted, flex: 1, minWidth: 0 }}>
                    {node.partitions.join(", ")}
                </Typography>
                <Chip size="small" variant="outlined" color={state.color} label={state.label}
                      sx={{ fontSize: FACILITY_TEXT.badge }} />
            </Stack>
            <Stack spacing={0.9}>
                {node.gpuTotal > 0 && (
                    <Meter label="GPUs given" value={percent(node.gpuGiven, node.gpuTotal)} colors={colors}
                           text={`${node.gpuGiven} of ${node.gpuTotal}`} />
                )}
                <Meter label="Cores given" value={percent(node.cpuGiven, node.cpuTotal)} colors={colors}
                       text={`${node.cpuGiven ?? "?"} of ${node.cpuTotal ?? "?"}`} />
                <Meter label="Memory given" value={percent(node.memoryGivenBytes, node.memoryTotalBytes)} colors={colors}
                       text={`${formatBytes(node.memoryGivenBytes)} of ${formatBytes(node.memoryTotalBytes)}`} />
                {state.color === "error" && node.reason && (
                    <Typography sx={{ fontSize: FACILITY_TEXT.note, color: colors.muted }}>{node.reason}</Typography>
                )}
            </Stack>
        </Box>
    );
}

function QueueCard({ queue, seeAll, colors }: { queue: Queue; seeAll: boolean; colors: Colors }) {
    const lineSx = { fontSize: FACILITY_TEXT.itemLine, color: colors.text };
    const noteSx = { fontSize: FACILITY_TEXT.note, color: colors.muted };
    const running = queue.jobs.filter((job) => job.state === "running");
    const pending = queue.jobs.filter((job) => job.state !== "running");
    const others = [
        queue.othersRunning ? `${queue.othersRunning} running` : null,
        queue.othersPending ? `${queue.othersPending} waiting` : null,
    ].filter(Boolean).join(" and ");
    const jobRow = (job: QueueJob) => (
        <Box key={job.id} data-testid={`queue-job-${job.id}`}>
            <Typography sx={lineSx}>
                {job.projectId != null ? (
                    <Link to={`/project/load/${job.projectId}`} style={{ color: "inherit" }}>{jobTitle(job)}</Link>
                ) : jobTitle(job)}
            </Typography>
            <Typography sx={noteSx}>{jobLine(job)}</Typography>
        </Box>
    );
    return (
        <Paper variant="outlined" data-testid="queue"
               sx={{ p: 2, borderRadius: 2, bgcolor: "transparent", borderColor: colors.border, color: colors.text }}>
            <MachineHeader name={`Queue (${queue.system})`} runs={null} main={false} colors={colors}
                           facts={["What the queue gave to jobs; how much they use it is known only on machines with a worker"]} />
            {queue.error ? (
                <Alert severity="warning">The queue did not answer.</Alert>
            ) : (
                <Stack spacing={1.75}>
                    {queue.nodes.length > 0 && (
                        <Box sx={{ display: "grid", gap: 1.5,
                                   gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" } }}>
                            {queue.nodes.map((node) => <QueueNodeCard key={node.name} node={node} colors={colors} />)}
                        </Box>
                    )}
                    <Stack spacing={1}>
                        <Typography sx={{ ...lineSx, fontWeight: 700 }}>
                            {seeAll ? "Protocols in the queue" : "Your protocols in the queue"}
                        </Typography>
                        {queue.jobs.length === 0 && (
                            <Typography sx={noteSx}>{seeAll ? "No protocol is in the queue now." : "None of yours is in the queue now."}</Typography>
                        )}
                        {running.map(jobRow)}
                        {pending.map(jobRow)}
                        {others && <Typography sx={noteSx}>Other jobs in the queue: {others}.</Typography>}
                    </Stack>
                </Stack>
            )}
        </Paper>
    );
}

function Section({ title, children, colors }: { title: string; children: React.ReactNode; colors: Colors }) {
    return (
        <Stack spacing={1}>
            <Typography sx={{ fontSize: FACILITY_TEXT.sectionTitle + 1, fontWeight: 800, color: colors.text }}>{title}</Typography>
            {children}
        </Stack>
    );
}

/** Settings → Instance: the machines (the ScipionWeb server with what it is), what they have in use right now,
 * what runs and what waits. */
export default function ResourcesPanel({ server = null }: { server?: InstanceResources | null } = {}) {
    const { colors, actionButtonSx, cardSx } = useFacilityStyles();
    const muiTheme = useTheme();
    const [data, setData] = useState<Resources | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
    const busy = useRef(false);

    const load = useCallback(async () => {
        if (busy.current) return;
        busy.current = true;
        setLoading(true);
        try {
            setData(await getResources());
            setError(null);
            setUpdatedAt(new Date());
        } catch (e: any) {
            setError(String(e?.message || "Failed to load the resources"));
        } finally {
            busy.current = false;
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") void load();
        }, REFRESH_MS);
        return () => window.clearInterval(timer);
    }, [load]);

    const mine = (data?.runs ?? []).filter((run) => run.mine || data?.seeAll);
    const others = (data?.runs ?? []).length - mine.length;
    const lineSx = { fontSize: FACILITY_TEXT.itemLine, color: colors.text };
    const noteSx = { fontSize: FACILITY_TEXT.note, color: colors.muted };

    return (
        <Card variant="outlined" sx={{ ...cardSx, borderRadius: 3 }}>
            <SectionHeader
                icon={<Activity size={19} />}
                title="Machines"
                subtitle={`What each machine running protocols is and has in use, refreshed every 10 s${
                    updatedAt ? ` (last at ${updatedAt.toLocaleTimeString()})` : ""}.`}
                colors={{ text: colors.text, muted: colors.muted, primary: muiTheme.palette.primary.main }}
                isDarkMode={muiTheme.palette.mode === "dark"}
                actions={
                    <Button size="small" variant="outlined" sx={actionButtonSx} disabled={loading}
                            startIcon={<RefreshCw size={15} />} onClick={() => void load()}>
                        Reload
                    </Button>
                }
            />
            <CardContent sx={{ pt: 1.5, px: 2.5 }}>
                <Stack spacing={2.5}>

                    {error && <Alert severity="error">{error}</Alert>}
                    {!data && !error && (
                        <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}><CircularProgress size={28} /></Box>
                    )}

                    {data && (
                        <>
                            <Stack spacing={2}>
                                {data.machines.length === 0 && (
                                    <Alert severity="info">
                                        No machine answered: the workers that run the protocols may be stopped.
                                    </Alert>
                                )}
                                {data.machines.map((machine) => (
                                    <MachineCard key={machine.hostname} machine={machine} seeAll={data.seeAll}
                                                 colors={colors} server={server} />
                                ))}
                                {/* The server, when no worker of it answered: at least what it is */}
                                {server && !data.machines.some((machine) => isServer(machine, server)) && (
                                    <Paper variant="outlined" data-testid="server-facts"
                                           sx={{ p: 2, borderRadius: 2, bgcolor: "transparent",
                                                 borderColor: colors.border, color: colors.text }}>
                                        <MachineHeader name={server.hostname || server.hostAlias} runs={null} main
                                                       facts={[...serverFacts(server),
                                                               `${formatBytes(server.ramTotalBytes)} memory`,
                                                               ...server.gpus.map((gpu) => gpu.name)]}
                                                       colors={colors} />
                                        <Typography sx={noteSx}>Its use now is not known: no worker runs on it.</Typography>
                                    </Paper>
                                )}
                            </Stack>

                            {(data.queues ?? []).map((queue) => (
                                <QueueCard key={queue.reportedBy ?? queue.system} queue={queue} seeAll={data.seeAll}
                                           colors={colors} />
                            ))}

                            <Section title={data.seeAll ? "Running now" : "Your runs now"} colors={colors}>
                                {mine.length === 0 && (
                                    <Typography sx={noteSx}>{data.seeAll ? "Nothing runs now." : "None of yours runs now."}</Typography>
                                )}
                                {mine.map((run) => (
                                    <Box key={run.id} data-testid={`run-${run.id}`}>
                                        <Typography sx={lineSx}>
                                            {run.projectId != null ? (
                                                <Link to={`/project/load/${run.projectId}`} style={{ color: "inherit" }}>
                                                    {runTitle(run)}
                                                </Link>
                                            ) : runTitle(run)}
                                        </Typography>
                                        <Typography sx={noteSx}>
                                            {[run.host, run.gpus ? `${run.gpus} GPU${run.gpus === 1 ? "" : "s"}` : null,
                                              run.queued ? `through the queue${run.queueName ? ` ${run.queueName}` : ""}` : null,
                                              run.streaming ? "in streaming" : null, since(run.startedAt)]
                                                .filter(Boolean).join(" · ")}
                                        </Typography>
                                    </Box>
                                ))}
                                {others > 0 && (
                                    <Typography sx={noteSx}>
                                        And {others} {others === 1 ? "run" : "runs"} of other users.
                                    </Typography>
                                )}
                            </Section>

                            <Section title={data.seeAll ? "Waiting" : "Yours waiting"} colors={colors}>
                                {data.waiting.length === 0 && <Typography sx={noteSx}>Nothing waits.</Typography>}
                                {data.waiting.map((row) => (
                                    <Box key={`${row.projectId}-${row.protocolId}`}
                                         data-testid={`waiting-${row.projectId}-${row.protocolId}`}>
                                        <Typography sx={lineSx}>
                                            {data.seeAll && !row.mine ? `${row.userName}: ` : ""}
                                            {row.protocolClassName ?? "A protocol"}
                                            {row.projectName ? ` in ${row.projectName}` : ""}
                                        </Typography>
                                        <Typography sx={noteSx}>{[row.reason, since(row.since)].filter(Boolean).join(" · ")}</Typography>
                                    </Box>
                                ))}
                            </Section>
                        </>
                    )}
                </Stack>
            </CardContent>
        </Card>
    );
}
