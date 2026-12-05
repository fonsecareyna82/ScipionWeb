// Updating ScipionWeb from Settings > Updates: the installed and published builds, starting an update or a
// rollback (it runs on the server in a process of its own, stopping and starting the API), and how it goes.
import { BASE_URL } from "@/config";
import { fetchWithAuth } from "./auth";
import { buildApiError, readPayload } from "./users";

export type UpdateStep = { number: number; title: string; failed: boolean; seconds: number | null };

export type UpdateStatus = {
  title: string;
  state: "running" | "done" | "failed" | "interrupted";
  startedAt: string;
  updatedAt: string;
  elapsed: number;
  logPath: string;
  steps: UpdateStep[];
  current: { number: number; title: string; elapsed: number; lastLine: string } | null;
  results: [string, string][];
  error: string;
  tail: string[];
  outcome: string;
};

export type PublishedBuild = {
  version: string;
  publishedAt: string;
  state: "newer" | "current" | "unknown";
  summary: string;
  checkedAt: string;
};

export type UpdateBackup = { name: string; when: string; madeBy: "update" | "rollback"; contents: string };

export type UpdatesOverview = {
  installed: { version: string; lastUpdateAt: string; lastUpdateVersion: string; buildKnown: boolean };
  published: PublishedBuild | null;
  canRun: boolean;
  whyNot: string;
  status: UpdateStatus | null;
  backups: UpdateBackup[];
};

async function request<T>(path: string, fallback: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithAuth(`${BASE_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!response.ok) throw await buildApiError(response, fallback);
  return (await readPayload(response)) as T;
}

export const getUpdates = () => request<UpdatesOverview>("/system/updates", "Failed to load the updates");

export const checkForUpdates = () =>
  request<PublishedBuild>("/system/updates/check", "The download servers could not be asked", { method: "POST" });

export const getUpdateStatus = () =>
  request<{ status: UpdateStatus | null }>("/system/updates/status", "Failed to read how the update goes");

export const startUpdate = (payload: { action: "update" | "rollback"; force?: boolean; backup?: string }) =>
  request<{ pid: number; output: string }>("/system/updates/start", "The update could not start",
    { method: "POST", body: JSON.stringify(payload) });
