import { describe, expect, it } from "vitest";

import type { MonitorWorkflowFilter, StreamingMonitorThresholds } from "@/services/ProjectService";
import { alertOnlyThresholds, filterChanges, filterHints, filtersToUpdate } from "@/components/monitor/workflow-filters";

const thresholds = {
  minDefocus: 1000, maxDefocus: 40000, maxAstigmatism: 1000, maxResolution: 6, maxFrameShift: 10, maxTotalDrift: 45,
  minParticles: null, maxDoseDifference: 5,
} as unknown as StreamingMonitorThresholds;

const filter = (extra: Partial<MonitorWorkflowFilter> = {}): MonitorWorkflowFilter => ({
  protocolId: "5", label: "CTF consensus", className: "XmippProtCTFConsensus", kind: "ctf", status: "running",
  running: true, thresholds: ["minDefocus", "maxDefocus", "maxAstigmatism", "maxResolution"],
  limits: { minDefocus: 1000, maxDefocus: 40000, maxAstigmatism: 1000, maxResolution: 6 }, otherCriteria: [],
  pending: false, appliedAt: null, history: [], ...extra,
});

describe("The filters of the workflow against the monitor's thresholds", () => {
  it("tell, threshold by threshold, what changes", () => {
    const rows = filterChanges(filter({ limits: { minDefocus: 1000, maxDefocus: 40000, maxAstigmatism: null, maxResolution: 6.0000000001 } }),
      thresholds);
    expect(rows.filter((row) => row.changed).map((row) => row.name)).toEqual(["maxAstigmatism"]);
  });

  it("only running ones need the thresholds", () => {
    const changed = { limits: { minDefocus: 1000, maxDefocus: 40000, maxAstigmatism: 1000, maxResolution: 17 } };
    expect(filtersToUpdate([filter(), filter({ protocolId: "6", ...changed }),
      filter({ protocolId: "7", running: false, ...changed })], thresholds).map((item) => item.protocolId)).toEqual(["6"]);
  });

  it("leave as alerts only what no running filter applies", () => {
    expect(alertOnlyThresholds([filter()])).toEqual(["maxDoseDifference", "maxFrameShift", "maxTotalDrift", "minParticles"]);
    expect(alertOnlyThresholds([filter({ running: false })])).toContain("maxResolution");
  });

  it("tell a plot only of its own thresholds, and only for running filters that take limits", () => {
    const other = { limits: { minDefocus: 1000, maxDefocus: 40000, maxAstigmatism: 1000, maxResolution: 17 } };
    const hints = filterHints([filter(), filter({ protocolId: "6", ...other }), filter({ protocolId: "7", running: false, ...other }),
      filter({ protocolId: "8", takesLimits: false, ...other })], thresholds, ["maxResolution"]);
    expect(hints.map((hint) => [hint.filter.protocolId, hint.rows.map((row) => [row.name, row.now, row.after])]))
      .toEqual([["6", [["maxResolution", 17, 6]]]]);
    expect(filterHints([filter({ protocolId: "6", ...other })], thresholds, ["maxAstigmatism"])).toEqual([]);
  });
});
