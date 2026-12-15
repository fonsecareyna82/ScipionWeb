import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { isGraphicsUnavailable, View3dError } from "@/components/analyze/view3d-error";

describe("View3dError", () => {
  it("tells in plain words that the browser refused the graphics card and offers the slices", () => {
    const onShowSlices = vi.fn();
    render(<View3dError message="Error creating WebGL context." onShowSlices={onShowSlices} />);

    expect(screen.getByText("This browser cannot draw the 3D view")).toBeInTheDocument();
    expect(screen.getByText(/hardware acceleration may be turned/)).toBeInTheDocument();
    expect(screen.getByText("The browser said: Error creating WebGL context.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show the slices" }));
    expect(onShowSlices).toHaveBeenCalledTimes(1);
  });

  it("shows any other error as it is", () => {
    render(<View3dError message="Surface mesh is empty." onShowSlices={() => undefined} />);

    expect(screen.getByText("Surface mesh is empty.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show the slices" })).not.toBeInTheDocument();
  });

  it("knows the browsers' ways of saying it", () => {
    expect(isGraphicsUnavailable("Error creating WebGL context.")).toBe(true);
    expect(isGraphicsUnavailable("WebGL2 is required for GPU volume rendering.")).toBe(true);
    expect(isGraphicsUnavailable("The 3D view keeps losing the graphics card.")).toBe(false);
    expect(isGraphicsUnavailable(null)).toBe(false);
  });
});
