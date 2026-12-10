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
  it("opens with the quick image only, and loads the full resolution one when asked", async () => {
    let resolveFull!: (result: { url: string; revoke: () => void }) => void;
    const loadFullImage = vi.fn(() => new Promise<{ url: string; revoke: () => void }>((done) => { resolveFull = done; }));
    render(<ImagePreviewDialog image={source({ loadFullImage })} onClose={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    expect(await within(dialog).findByRole("img")).toHaveAttribute("src", "blob:quick");
    expect(loadFullImage).not.toHaveBeenCalled();
    expect(within(dialog).queryByTestId("preview-quality-badge")).not.toBeInTheDocument();

    const button = within(dialog).getByRole("button", { name: "Full resolution" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button);
    expect(await within(dialog).findByTestId("preview-quality-badge")).toHaveTextContent("Loading full resolution…");
    resolveFull({ url: "blob:full", revoke: vi.fn() });
    await waitFor(() => expect(within(dialog).getByTestId("preview-quality-badge")).toHaveTextContent(/^Full resolution/));
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:full");
    expect(within(dialog).getByRole("button", { name: "Full resolution" })).toHaveAttribute("aria-pressed", "true");
    expect(loadFullImage).toHaveBeenCalledTimes(1);
  });

  it("goes back to the quick image and to the full one again without reading them again", async () => {
    const loadImage = vi.fn(async () => ({ url: "blob:quick", revoke: vi.fn() }));
    const loadFullImage = vi.fn(async () => ({ url: "blob:full", revoke: vi.fn() }));
    render(<ImagePreviewDialog image={source({ loadImage, loadFullImage })} onClose={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    await within(dialog).findByRole("img");
    const button = within(dialog).getByRole("button", { name: "Full resolution" });

    fireEvent.click(button);
    await waitFor(() => expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:full"));
    fireEvent.click(button);
    await waitFor(() => expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:quick"));
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(within(dialog).getByText(/^Preview/)).toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:full"));

    expect(loadImage).toHaveBeenCalledTimes(1);
    expect(loadFullImage).toHaveBeenCalledTimes(1);
  });

  it("keeps the quick image when the full resolution one cannot be loaded, and lets it be asked again", async () => {
    const loadFullImage = vi.fn(async () => { throw new Error("too big"); });
    render(<ImagePreviewDialog image={source({ loadFullImage })} onClose={vi.fn()} />);
    const dialog = await screen.findByRole("dialog", { name: "Image preview" });
    await within(dialog).findByRole("img");
    fireEvent.click(within(dialog).getByRole("button", { name: "Full resolution" }));
    const retry = await within(dialog).findByRole("button", { name: "Full resolution (try again)" });
    expect(within(dialog).getByRole("img")).toHaveAttribute("src", "blob:quick");
    expect(within(dialog).queryByText("Image preview unavailable")).not.toBeInTheDocument();
    fireEvent.click(retry);
    await waitFor(() => expect(loadFullImage).toHaveBeenCalledTimes(2));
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
