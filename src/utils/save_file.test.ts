import { describe, expect, it } from "vitest";

import { fileStem } from "@/utils/save_file";

describe("fileStem", () => {
  it("names files as the server does", () => {
    expect(fileStem("Workflow 2D (Krios)_final")).toBe("Workflow_2D__Krios__final");
  });
});
