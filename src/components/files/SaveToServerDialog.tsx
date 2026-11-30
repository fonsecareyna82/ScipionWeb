// src/components/files/SaveToServerDialog.tsx
// Keeping a file the server makes (a report, a workflow file) in a folder of the file browser: our file dialog in
// its save mode, as the protocols' export uses it; the server writes it there.
import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";

import RemoteFileDialog, { type RemoteEntry, type RemotePreview } from "@/components/files/RemoteFileDialog";
import { useProjectService } from "@/ProjectServiceContext";

/** A layer of its own above everything, the panels that opened it too (e.g. the project overview, itself above
 * the page's windows). */
function useTopLayer(): HTMLElement | null {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const element = document.createElement("div");
    Object.assign(element.style, { position: "fixed", left: "0", top: "0", width: "0", height: "0",
                                   zIndex: "2147483647" });
    // The page's styles and its dark mode
    element.classList.add("projectpage-widget-root");
    element.classList.toggle("dark", document.documentElement.classList.contains("dark"));
    document.body.appendChild(element);
    setHost(element);
    return () => { element.remove(); };
  }, []);
  return host;
}

type Props = {
  title: string;
  defaultFilename: string;
  filenameLabel?: string;
  onClose: () => void;
  /** Makes the file and writes it in that folder with that name; where it went. */
  save: (directoryPath: string, filename: string) => Promise<{ path?: string; filename?: string }>;
};

export default function SaveToServerDialog({ title, defaultFilename, filenameLabel = "File name", onClose,
                                             save }: Props) {
  const svc = useProjectService();
  const [busy, setBusy] = useState(false);
  const host = useTopLayer();

  const resolveBrowserPaths = useCallback(async () => await svc.resolveBrowserPaths(-1, -1), [svc]);
  const listRemoteDirectory = useCallback(async (relPath: string): Promise<RemoteEntry[]> => {
    const items = await svc.listRemoteDirectory(-1, -1, relPath ?? "");
    return Array.isArray(items) ? (items as RemoteEntry[]) : [];
  }, [svc]);
  const previewRemoteEntry = useCallback(async (relPath: string): Promise<RemotePreview | null> =>
    await svc.previewRemoteEntry(-1, -1, relPath ?? ""), [svc]);
  const buildDownloadUrl = useCallback((relPath: string, inline = false) =>
    svc.buildProtocolDownloadUrl("-1", "-1", relPath ?? "", inline), [svc]);

  const onPick = useCallback((directoryPath: string, _entry: RemoteEntry, filename?: string) => {
    const folder = String(directoryPath ?? "").trim();
    const name = String(filename ?? "").trim();
    if (!folder || !name) {
      toast.error(!folder ? "Choose a folder." : "Give the file a name.");
      return;
    }
    setBusy(true);
    save(folder, name).then((result) => {
      toast.success(`Saved as ${result.path ?? `${folder}/${result.filename ?? name}`}`);
      onClose();
    }).catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : "The file could not be saved");
    }).finally(() => setBusy(false));
  }, [onClose, save]);

  if (!host) return null;
  return (
    <RemoteFileDialog
      open
      portalContainer={host}
      onClose={() => { if (!busy) onClose(); }}
      title={title}
      protocolId={-1}
      mode="save"
      defaultFilename={defaultFilename}
      filenameLabel={filenameLabel}
      confirmLabel={busy ? "Saving…" : "Save"}
      closeOnPick={false}
      busy={busy}
      resolveBrowserPaths={resolveBrowserPaths}
      listRemoteDirectory={listRemoteDirectory}
      previewRemoteEntry={previewRemoteEntry}
      buildDownloadUrl={buildDownloadUrl}
      onPick={onPick}
    />
  );
}
