import { afterEach, describe, expect, it } from "vitest";

import { customPlotHelp, customPlotTitle, isValidCustomPlot, readCustomPlots, sharesScale } from "@/components/monitor/custom-plots";

afterEach(() => localStorage.clear());

describe("The plots made by the user", () => {
  it("are named after what they draw", () => {
    expect(customPlotTitle({ kind: "scatter", metrics: ["defocusU", "resolution"] })).toBe("CTF resolution vs Defocus U");
    expect(customPlotTitle({ kind: "histogram", metrics: ["totalDrift"] })).toBe("Total drift distribution");
    expect(customPlotTitle({ kind: "time", metrics: ["totalDrift"] })).toBe("Total drift");
    expect(customPlotTitle({ kind: "time", metrics: ["totalDrift", "resolution"] })).toBe("Total drift and CTF resolution");
  });

  it("draw over the session up to three values of one unit, and the other kinds their own number of values", () => {
    expect(isValidCustomPlot({ kind: "time", metrics: ["totalDrift", "resolution", "astigmatism"] })).toBe(true);
    expect(isValidCustomPlot({ kind: "time", metrics: ["totalDrift", "resolution", "astigmatism", "defocusU"] })).toBe(false);
    expect(isValidCustomPlot({ kind: "time", metrics: ["totalDrift", "particles"] })).toBe(false);
    expect(isValidCustomPlot({ kind: "time", metrics: [] })).toBe(false);
    expect(isValidCustomPlot({ kind: "scatter", metrics: ["particles", "resolution"] })).toBe(true);
    expect(isValidCustomPlot({ kind: "scatter", metrics: ["resolution", "resolution"] })).toBe(false);
    expect(isValidCustomPlot({ kind: "histogram", metrics: ["particles", "resolution"] })).toBe(false);
  });

  it("draw defocus U against V on one scale, and say the astigmatism is how far from the equal line", () => {
    expect(sharesScale({ kind: "scatter", metrics: ["defocusU", "defocusV"] })).toBe(true);
    expect(sharesScale({ kind: "scatter", metrics: ["defocusV", "defocusU"] })).toBe(true);
    // The same unit is not enough: the CTF resolution and the defocus are both in Å
    expect(sharesScale({ kind: "scatter", metrics: ["defocusU", "resolution"] })).toBe(false);
    expect(sharesScale({ kind: "time", metrics: ["defocusU", "defocusV"] })).toBe(false);
    expect(customPlotHelp({ kind: "scatter", metrics: ["defocusU", "defocusV"] })).toContain("astigmatism");
    expect(customPlotHelp({ kind: "scatter", metrics: ["defocusU", "resolution"] }))
      .toContain("Points that line up show that the two values go together.");
  });

  it("read back only the plots that can be drawn", () => {
    localStorage.setItem("plots", JSON.stringify({ spa: [
      { id: "a", kind: "scatter", metrics: ["defocusU", "resolution"], hidden: true },
      { id: "b", kind: "time", metrics: ["unknown"] },
      { id: "c", kind: "pie", metrics: ["resolution"] },
      { kind: "histogram", metrics: ["resolution"] },
    ] }));
    expect(readCustomPlots("plots")).toEqual([{ id: "a", kind: "scatter", metrics: ["defocusU", "resolution"], hidden: true }]);
    localStorage.setItem("plots", "not json");
    expect(readCustomPlots("plots")).toEqual([]);
  });
});
