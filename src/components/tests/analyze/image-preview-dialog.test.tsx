import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ImagePreviewDialog, type ImagePreviewSource } from "../../analyze/image-preview-dialog";

function source(overrides: Partial<ImagePreviewSource>): ImagePreviewSource {
  return {
    title: "Image",
    path: "/data/image.mrc",
    loadImage: async () => ({ url: "blob:quick", revoke: vi.fn() }),
    ...overrides,
  };
}

describe("ImagePreviewDialog", () => {
  it("shows on the image that the full resolution one is loading, then that it arrived", async () => {
    let resolveFull!: (result: { url: string; revoke: () => void }) => void;
    render(
      <ImagePreviewDialog
        image={source({ loadFullImage: () => new Promise((done) => { resolveFull = done; }) })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    expect(await within(dialog).findByTestId("preview-quality-badge")).toHaveTextContent("Loading full resolution…");
    resolveFull({ url: "blob:full", revoke: vi.fn() });
    await waitFor(() => expect(within(dialog).getByTestId("preview-quality-badge")).toHaveTextContent(/^Full resolution/));
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:full");
  });

  it("keeps the quick image when the full resolution one cannot be loaded", async () => {
    render(
      <ImagePreviewDialog
        image={source({ loadFullImage: async () => { throw new Error("too big"); } })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    await waitFor(() => expect(within(dialog).getByText(/^Preview/)).toBeInTheDocument());
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:quick");
    expect(within(dialog).queryByText("Image preview unavailable")).not.toBeInTheDocument();
  });

  it("shows the full resolution image when only it can be loaded", async () => {
    render(
      <ImagePreviewDialog
        image={source({
          loadImage: async () => { throw new Error("no quick image"); },
          loadFullImage: async () => ({ url: "blob:full", revoke: vi.fn() }),
        })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    expect(await within(dialog).findByRole("img")).toHaveAttribute("src", "blob:full");
    expect(within(dialog).getByTestId("preview-quality-badge")).toHaveTextContent(/^Full resolution/);
    expect(within(dialog).queryByText("Image preview unavailable")).not.toBeInTheDocument();
  });

  it("shows an error only when no image can be loaded", async () => {
    render(
      <ImagePreviewDialog
        image={source({
          loadImage: async () => { throw new Error("Unreadable file"); },
          loadFullImage: async () => { throw new Error("Unreadable file"); },
        })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    expect(await within(dialog).findByText("Image preview unavailable")).toBeInTheDocument();
    expect(within(dialog).getByText("Unreadable file")).toBeInTheDocument();
  });

  it("does not let a late quick image replace the full resolution one", async () => {
    let resolveQuick!: (result: { url: string; revoke: () => void }) => void;
    const revokeQuick = vi.fn();
    render(
      <ImagePreviewDialog
        image={source({
          loadImage: () => new Promise((done) => { resolveQuick = done; }),
          loadFullImage: async () => ({ url: "blob:full", revoke: vi.fn() }),
        })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    expect(await within(dialog).findByRole("img")).toHaveAttribute("src", "blob:full");
    resolveQuick({ url: "blob:quick", revoke: revokeQuick });
    await waitFor(() => expect(revokeQuick).toHaveBeenCalledTimes(1));
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:full");
  });

  it("draws the overlay points over the image in the pixels of the image it was scaled from", async () => {
    render(
      <ImagePreviewDialog
        image={source({
          loadImage: async () => ({ url: "blob:quick", revoke: vi.fn(), originalWidth: 4096, originalHeight: 4096 }),
          overlay: { label: "Particles", load: async () => ({ points: [{ x: 100, y: 200 }, { x: 3000, y: 50 }], boxSize: 180 }) },
        })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    const overlay = await within(dialog).findByTestId("preview-overlay");

    expect(overlay).toHaveAttribute("viewBox", "0 0 4096 4096");
    const circles = overlay.querySelectorAll("circle");
    expect([...circles].map((circle) => [circle.getAttribute("cx"), circle.getAttribute("cy"), circle.getAttribute("r")]))
      .toEqual([["100", "200", "90"], ["3000", "50", "90"]]);
    expect(within(dialog).getByRole("button", { name: "Particles (2)" })).toHaveAttribute("aria-pressed", "true");
  });

  it("starts with the overlay hidden when asked, and fits its points in their own image", async () => {
    render(
      <ImagePreviewDialog
        image={source({
          loadImage: async () => ({ url: "blob:quick", revoke: vi.fn(), originalWidth: 4096, originalHeight: 4096 }),
          overlay: { label: "Particles", hidden: true,
                     load: async () => ({ points: [{ x: 10, y: 10 }], imageSize: { width: 1024, height: 1024 } }) },
        })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    const toggle = await within(dialog).findByRole("button", { name: "Particles (1)" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(within(dialog).queryByTestId("preview-overlay")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(await within(dialog).findByTestId("preview-overlay")).toHaveAttribute("viewBox", "0 0 1024 1024");
  });

  it("draws the overlay in the colour chosen, and keeps it for the next images", async () => {
    window.localStorage.clear();
    const image = source({
      loadImage: async () => ({ url: "blob:quick", revoke: vi.fn(), originalWidth: 100, originalHeight: 100 }),
      overlay: { label: "Particles", load: async () => ({ points: [{ x: 10, y: 10 }] }) },
    });
    const { unmount } = render(<ImagePreviewDialog image={image} onClose={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    const circle = () => within(screen.getByRole("dialog", { name: "Image preview" }))
      .getByTestId("preview-overlay").querySelector("circle");
    await within(dialog).findByTestId("preview-overlay");
    expect(circle()).toHaveAttribute("stroke", "#22c55e");

    fireEvent.change(within(dialog).getByLabelText("Particles color"), { target: { value: "#ff00ff" } });
    expect(circle()).toHaveAttribute("stroke", "#ff00ff");

    unmount();
    render(<ImagePreviewDialog image={image} onClose={vi.fn()} />);
    await within(await screen.findByRole("dialog", { name: "Image preview" })).findByTestId("preview-overlay");
    expect(circle()).toHaveAttribute("stroke", "#ff00ff");
    window.localStorage.clear();
  });

  it("hides and shows the overlay points again", async () => {
    render(
      <ImagePreviewDialog
        image={source({
          loadImage: async () => ({ url: "blob:quick", revoke: vi.fn(), originalWidth: 100, originalHeight: 100 }),
          overlay: { label: "Particles", load: async () => ({ points: [{ x: 10, y: 10 }] }) },
        })}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    await within(dialog).findByTestId("preview-overlay");
    const toggle = within(dialog).getByRole("button", { name: "Particles (1)" });

    fireEvent.click(toggle);
    expect(within(dialog).queryByTestId("preview-overlay")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(within(dialog).getByTestId("preview-overlay")).toBeInTheDocument();
  });
});
