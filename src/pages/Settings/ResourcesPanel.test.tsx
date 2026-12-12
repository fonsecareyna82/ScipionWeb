import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ResourcesPanel, { jobLine, nodeState, runTitle } from "./ResourcesPanel";
import { getResources, type Queue, type QueueJob, type Resources, type ResourceRun } from "@/api/resources";

vi.mock("@/api/resources", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/api/resources")>()),
    getResources: vi.fn(),
}));

const GB = 1024 ** 3;

const mine: ResourceRun = { id: 1, mine: true, host: "gpu1", gpus: 1, gpuIds: ["0"], queued: false,
    startedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), streaming: true, userId: 1, userName: "Ana Test",
    projectId: 5, projectName: "Apoferritin", protocolId: "12", protocolClassName: "ProtRelionClassify3D",
    protocolLabel: "3D classes", queueName: null, queueJobId: null };
const another: ResourceRun = { id: 2, mine: false, host: "gpu1", gpus: 1, gpuIds: ["2"], queued: false,
    startedAt: null, streaming: false };

const resources: Resources = {
    available: true, error: null, seeAll: false,
    machines: [{
        hostname: "gpu1", error: null, cpuCount: 64, load1: 32, load5: 30, memoryTotalBytes: 512 * GB,
        memoryAvailableBytes: 256 * GB, gpuError: null, runs: 2,
        disks: [{ label: "scratch", path: "/scratch", totalBytes: 4000 * GB, freeBytes: 1000 * GB }],
        gpus: [
            { index: "0", name: "A100", busy: 91, memoryUsedBytes: 30 * GB, memoryTotalBytes: 40 * GB, temperature: 64,
                state: "busy", uses: [{ kind: "run", run: mine, memoryBytes: 29 * GB }] },
            { index: "1", name: "A100", busy: 40, memoryUsedBytes: 2 * GB, memoryTotalBytes: 40 * GB, temperature: 50,
                state: "busy", uses: [{ kind: "other", memoryBytes: 2 * GB }] },
            { index: "2", name: "A100", busy: 0, memoryUsedBytes: 0, memoryTotalBytes: 40 * GB, temperature: 33,
                state: "reserved", uses: [{ kind: "reserved", run: another, memoryBytes: 0 }] },
            { index: "3", name: "A100", busy: 0, memoryUsedBytes: 0, memoryTotalBytes: 40 * GB, temperature: 31,
                state: "free", uses: [] },
        ],
    }],
    runs: [mine, another],
    waiting: [{ mine: true, userName: "Ana Test", projectId: 5, projectName: "Apoferritin", protocolId: "13",
        protocolClassName: "ProtRelionRefine3D", status: "launched", since: null,
        reason: "Waits for a free run slot: 2 of 2 in use" }],
};

const queuedJob: QueueJob = { id: "701", state: "running", reason: null, partition: "gpu", nodes: "mayr", gpus: 2,
    gpuIndexes: { mayr: ["0", "1"] }, cores: 8, startedAt: new Date(Date.now() - 3_600_000).toISOString(),
    submittedAt: null, mine: true, userName: "Ana Test", projectId: 5, projectName: "Apoferritin", protocolId: "41",
    protocolClassName: "ProtRelionClassify2D", protocolLabel: "2D classes" };

const queue: Queue = {
    system: "SLURM", error: null, reportedBy: "gpu1", othersRunning: 3, othersPending: 1,
    nodes: [
        { name: "mayr", state: "mixed", partitions: ["gpu", "fast"], cpuTotal: 48, cpuGiven: 30,
            memoryTotalBytes: 384 * GB, memoryGivenBytes: 192 * GB, gpuTotal: 4, gpuGiven: 3, reason: null },
        { name: "milgrom", state: "down+drain", partitions: ["gpu"], cpuTotal: 80, cpuGiven: 0,
            memoryTotalBytes: 384 * GB, memoryGivenBytes: 0, gpuTotal: 4, gpuGiven: 0, reason: "Disk_full" },
    ],
    jobs: [queuedJob, { ...queuedJob, id: "700", state: "pending", reason: "waits for free GPUs, cores or memory",
        nodes: null, gpus: 1, gpuIndexes: {}, startedAt: null, protocolId: "42", protocolLabel: "3D refine" }],
};

const server = {
    hostAlias: "localhost", hostname: "gpu1", fqdn: "gpu1.cnb.csic.es", schedulerName: "slurm",
    operatingSystem: "Linux", architecture: "x86_64", cpuModel: "AMD EPYC 7543", physicalCores: 32, logicalCores: 64,
    ramTotalBytes: 512 * GB, gpuCount: 1, gpus: [{ index: 0, name: "NVIDIA A100", memoryTotalBytes: 40 * GB }],
};

function renderPage(props: { server?: typeof server | null } = {}) {
    return render(<MemoryRouter><ResourcesPanel {...props} /></MemoryRouter>);
}

describe("ResourcesPanel", () => {
    beforeEach(() => vi.mocked(getResources).mockResolvedValue(resources));

    it("shows each GPU with whose run holds it, and the user's own runs and waits", async () => {
        renderPage();
        const machine = await screen.findByTestId("machine-gpu1");
        expect(machine).toHaveTextContent("Processors (64)");
        expect(machine).toHaveTextContent("50 % busy");
        expect(machine).toHaveTextContent("1000 GB free");

        expect(within(screen.getByTestId("gpu-0")).getByText(/Your 3D classes in Apoferritin/)).toBeInTheDocument();
        expect(screen.getByTestId("gpu-0")).toHaveTextContent("In use");
        expect(screen.getByTestId("gpu-1")).toHaveTextContent("A program outside the projects");
        expect(screen.getByTestId("gpu-2")).toHaveTextContent("Another user · given, not used now");
        expect(screen.getByTestId("gpu-3")).toHaveTextContent("Free");

        expect(screen.getByTestId("run-1")).toHaveTextContent("in streaming");
        expect(screen.getByTestId("run-1")).toHaveTextContent("for 2 h");
        expect(screen.queryByTestId("run-2")).not.toBeInTheDocument();
        expect(screen.getByText("And 1 run of other users.")).toBeInTheDocument();
        expect(screen.getByTestId("waiting-5-13")).toHaveTextContent("Waits for a free run slot: 2 of 2 in use");
    });

    it("shows the queue: its nodes and the protocols in it", async () => {
        vi.mocked(getResources).mockResolvedValue({ ...resources, queues: [queue] });
        renderPage();
        const card = await screen.findByTestId("queue");
        expect(card).toHaveTextContent("Queue (SLURM)");
        expect(screen.getByTestId("queue-node-mayr")).toHaveTextContent("Partly in use");
        expect(screen.getByTestId("queue-node-mayr")).toHaveTextContent("3 of 4");
        expect(screen.getByTestId("queue-node-milgrom")).toHaveTextContent("Not available");
        expect(screen.getByTestId("queue-node-milgrom")).toHaveTextContent("Disk_full");
        expect(screen.getByTestId("queue-job-701")).toHaveTextContent("Your 2D classes in Apoferritin");
        expect(screen.getByTestId("queue-job-701")).toHaveTextContent("On mayr · GPUs 0, 1 · partition gpu · job 701 · for 1 h");
        expect(screen.getByTestId("queue-job-700")).toHaveTextContent("Waiting: waits for free GPUs, cores or memory · 1 GPU");
        expect(card).toHaveTextContent("Other jobs in the queue: 3 running and 1 waiting.");
    });

    it("says when the queue does not answer, and shows no queue without one", async () => {
        vi.mocked(getResources).mockResolvedValue({ ...resources, queues: [{ ...queue, error: "x", nodes: [], jobs: [] }] });
        renderPage();
        expect(await screen.findByText("The queue did not answer.")).toBeInTheDocument();
    });

    it("names the state of a node and where a job is", () => {
        expect(nodeState(queue.nodes[0]).label).toBe("Partly in use");
        expect(nodeState({ ...queue.nodes[0], state: "allocated" }).label).toBe("Full");
        expect(nodeState({ ...queue.nodes[0], state: "idle" }).label).toBe("Free");
        expect(jobLine({ ...queuedJob, gpuIndexes: { a: ["0"], b: ["1"] } }, Date.now()))
            .toContain("GPU 0 on a · GPU 1 on b");
    });

    it("says when no machine answers", async () => {
        vi.mocked(getResources).mockResolvedValue({ ...resources, machines: [], runs: [], waiting: [] });
        renderPage();
        expect(await screen.findByText(/No machine answered/)).toBeInTheDocument();
        expect(screen.getByText("None of yours runs now.")).toBeInTheDocument();
    });

    it("names whose run it is for who sees everything", () => {
        expect(runTitle({ ...mine, mine: false })).toBe("Ana Test: 3D classes in Apoferritin");
        expect(runTitle(another)).toBe("Another user");
    });
    it("tells what the ScipionWeb server is on its own machine", async () => {
        renderPage({ server });
        const machine = await screen.findByTestId("machine-gpu1");
        expect(machine).toHaveTextContent("ScipionWeb server");
        expect(machine).toHaveTextContent("AMD EPYC 7543 · 32 cores · 64 threads · Linux x86_64 · Scheduler: slurm");
        expect(screen.queryByTestId("server-facts")).not.toBeInTheDocument();
    });

    it("still tells what the server is when no worker runs on it", async () => {
        vi.mocked(getResources).mockResolvedValue({ ...resources, machines: [], runs: [], waiting: [] });
        renderPage({ server });
        const facts = await screen.findByTestId("server-facts");
        expect(facts).toHaveTextContent("AMD EPYC 7543");
        expect(facts).toHaveTextContent("NVIDIA A100");
        expect(facts).toHaveTextContent("Its use now is not known");
    });
});
