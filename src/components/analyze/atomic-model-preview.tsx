import { useEffect, useState } from "react";
import { Box, CircularProgress, Typography } from "@mui/material";
import { useProjectService } from "@/ProjectServiceContext";
import type { AtomicModelAlone } from "@/api/projects";
import AtomicModelView from "./atomic-model-view";
import type { MeshAtomicStyle } from "./atomic-model-render";

const PREVIEW_STYLE: MeshAtomicStyle = { representation: "backbone", colorBy: "chain" };

/** Whether an output class is an atomic model, or a set of them. */
export function isAtomicModelOutputClass(className?: string) {
  const kind = (className ?? "").replace(/\s+/g, "").toLowerCase();
  return kind === "atomstruct" || kind === "pdbfile" || kind === "atomstructflex"
    || kind === "setofatomstructs" || kind === "setofpdbs";
}

/** A small 3D view of an atomic model output (the first model of a set), to look at it before analyzing it. */
export default function AtomicModelPreview({
  projectId,
  protocolId,
  outputName,
}: {
  projectId: number;
  protocolId: number;
  outputName: string;
}) {
  const svc = useProjectService();
  const [model, setModel] = useState<AtomicModelAlone | null>(null);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setModel(null);
    setError(null);
    if (typeof svc?.fetchOutputAtomicModels !== "function" || typeof svc?.fetchAtomicModelAlone !== "function") {
      setError("This atomic model cannot be shown here");
      return;
    }
    (async () => {
      try {
        const items = await svc.fetchOutputAtomicModels!(projectId, protocolId, outputName);
        if (cancelled) return;
        setCount(items.length);
        if (!items.length) {
          setError("This output has no atomic models");
          return;
        }
        const data = await svc.fetchAtomicModelAlone!(projectId, protocolId, outputName, items[0].itemId ?? null);
        if (!cancelled) setModel(data);
      } catch (reason: any) {
        if (!cancelled) setError(reason?.message || "The atomic model could not be read");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [svc, projectId, protocolId, outputName]);

  return (
    <Box sx={{ width: "100%", display: "flex", flexDirection: "column", gap: 1 }}>
      <Box sx={{ position: "relative", width: "100%", height: 380, bgcolor: "#e8ecf1", borderRadius: 1, overflow: "hidden" }}>
        {model && <AtomicModelView model={model} style={PREVIEW_STYLE} onError={setError} />}
        {!model && !error && (
          <Box sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <CircularProgress size={24} />
          </Box>
        )}
        {error && (
          <Box sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", p: 2 }}>
            <Typography color="error" sx={{ fontSize: 13.5, textAlign: "center" }}>{error}</Typography>
          </Box>
        )}
      </Box>
      {model && (
        <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>
          {`${model.fileName}: ${model.atomCount.toLocaleString("en-US")} atoms in ${model.chains.length} chain` +
            (model.chains.length === 1 ? "" : "s") +
            (count > 1 ? `; the first of ${count} models.` : ".") +
            " Drag to turn, wheel to zoom. Analyze output for more."}
        </Typography>
      )}
    </Box>
  );
}
