import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pluginsMocks = vi.hoisted(() => ({ fetchPluginInstallRequirements: vi.fn() }));
vi.mock("@/api/plugins", () => pluginsMocks);

import { useInstallRequirements, type InstallAnswers } from "@/components/plugins/PluginLicenseDialog";

const LICENSE = { needsLicense: true, license: { title: "Program license", url: "https://example.org/license" },
                  missingPrograms: [] as string[] };

function Asker({ onAnswer }: { onAnswer: (answers: InstallAnswers | null) => void }) {
  const { ask, dialog, isAsking } = useInstallRequirements();
  return (
    <>
      <button type="button" onClick={() => void ask("scipion-em-x", "x").then(onAnswer)}>Install</button>
      <span>{isAsking ? "asking" : "idle"}</span>
      {dialog}
    </>
  );
}

describe("useInstallRequirements", () => {
  beforeEach(() => pluginsMocks.fetchPluginInstallRequirements.mockReset());

  it("installs at once a plugin that needs nothing asked", async () => {
    pluginsMocks.fetchPluginInstallRequirements.mockResolvedValue({ needsLicense: false, license: null, missingPrograms: [] });
    const onAnswer = vi.fn();
    render(<Asker onAnswer={onAnswer} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Install" })));
    expect(onAnswer).toHaveBeenCalledWith({});
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks to accept the license, with a link to read it", async () => {
    pluginsMocks.fetchPluginInstallRequirements.mockResolvedValue(LICENSE);
    const onAnswer = vi.fn();
    render(<Asker onAnswer={onAnswer} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Install" })));
    expect(screen.getByText("asking")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Program license" })).toHaveAttribute("href", "https://example.org/license");
    const install = screen.getAllByRole("button", { name: "Install" }).at(-1)!;
    expect(install).toBeDisabled();
    fireEvent.click(screen.getByLabelText("I have read and accept the license"));
    await act(async () => fireEvent.click(install));
    expect(onAnswer).toHaveBeenCalledWith({ acceptLicense: true });
    expect(screen.getByText("idle")).toBeInTheDocument();
  });

  it("cancelling installs nothing", async () => {
    pluginsMocks.fetchPluginInstallRequirements.mockResolvedValue(LICENSE);
    const onAnswer = vi.fn();
    render(<Asker onAnswer={onAnswer} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Install" })));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    expect(onAnswer).toHaveBeenCalledWith(null);
  });

  it("cannot install while the server lacks a program it needs", async () => {
    pluginsMocks.fetchPluginInstallRequirements.mockResolvedValue({ ...LICENSE, missingPrograms: ["flatpak"] });
    render(<Asker onAnswer={vi.fn()} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Install" })));
    expect(screen.getByText(/This server lacks what the installation needs: flatpak/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("I have read and accept the license"));
    expect(screen.getAllByRole("button", { name: "Install" }).at(-1)).toBeDisabled();
  });
});
