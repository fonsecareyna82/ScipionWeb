import { describe, expect, it } from "vitest";

import { unsupportedViewReason } from "./protocol_viewer_action_result";

describe("why a viewer result cannot be shown", () => {
  it("names the program that is not installed", () => {
    expect(unsupportedViewReason("program_missing", "aliview"))
      .toBe("aliview is not installed on the server, so it cannot be opened.");
    expect(unsupportedViewReason("desktop_command")).toContain("external desktop program");
  });
});
