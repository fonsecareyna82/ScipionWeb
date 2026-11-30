// src/components/projects/ProjectResultsContext.tsx
// Hands the project's final results (the outputs marked as the good ones) to graph cards, which React Flow renders
// without props from the page: a card shows a star when its protocol has one.
import { createContext, useContext } from "react";

import type { ProjectResult } from "@/services/ProjectService";

/** Protocol id -> its outputs marked as final results. */
export type ProjectResultsByProtocol = Map<string, ProjectResult[]>;

export type ProjectResultsContextValue = {
  byProtocol: ProjectResultsByProtocol;
  /** Mark an output of a protocol as a final result, or no longer; absent when the user cannot change them. */
  toggle?: (protocolId: string, outputName: string, marked: boolean) => Promise<void>;
};

export const ProjectResultsContext = createContext<ProjectResultsContextValue | null>(null);

export function useProjectResultsContext(): ProjectResultsContextValue | null {
  return useContext(ProjectResultsContext);
}

export function useProtocolResults(protocolId: unknown): ProjectResult[] {
  return useContext(ProjectResultsContext)?.byProtocol.get(String(protocolId ?? "")) ?? [];
}

export function resultsByProtocol(results: ProjectResult[]): ProjectResultsByProtocol {
  const byProtocol: ProjectResultsByProtocol = new Map();
  for (const result of results) {
    const key = String(result.protocolId);
    byProtocol.set(key, [...(byProtocol.get(key) ?? []), result]);
  }
  return byProtocol;
}

/** "outputVolume — final map, 3.2 Å" for each, one per line. */
export function resultsTitle(results: ProjectResult[]): string {
  return "Final result: " + results.map((result) => result.note ? `${result.outputName} — ${result.note}`
    : result.outputName).join("; ");
}
