import { useEffect, useState } from "react";
import {
  Box,
  Button,
  CircularProgress,
  Divider,
  List,
  ListItemButton,
  ListItemText,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { useProjectService } from "@/ProjectServiceContext";
import type { AtomicModelAlone, OutputAtomicModel } from "@/api/projects";
import AtomicModelView from "./atomic-model-view";
import type { MeshAtomicStyle } from "./atomic-model-render";
import VolumeViewer from "./volume-viewer";
import AtomicBFactorLegend from "./atomic-bfactor-legend";
import ExternalViewersBar from "./ExternalViewersBar";
import { MAX_DRAWN_BONDS } from "./volume-3d-types";

/** An atomic model output (one model or a set of models) shown on its own, or over the map it belongs to. */
export default function AtomicModelViewer({
  projectId,
  protocolId,
  outputName,
}: {
  projectId: number;
  protocolId: number;
  outputName: string;
}) {
  const svc = useProjectService();
  const [models, setModels] = useState<OutputAtomicModel[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [model, setModel] = useState<AtomicModelAlone | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState<MeshAtomicStyle>({ representation: "backbone", colorBy: "chain" });
  const [resetViewKey, setResetViewKey] = useState(0);
  const [withMap, setWithMap] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setModels(null);
    if (typeof svc?.fetchOutputAtomicModels !== "function") {
      setModels([]);
      return;
    }
    svc.fetchOutputAtomicModels(projectId, protocolId, outputName)
      .then((items) => {
        if (cancelled) return;
        setModels(items);
        setSelected(items.length ? items[0].itemId ?? "" : null);
      })
      .catch((reason: any) => {
        if (cancelled) return;
        setModels([]);
        setError(reason?.message || "The atomic models could not be read");
      });
    return () => {
      cancelled = true;
    };
  }, [svc, projectId, protocolId, outputName]);

  useEffect(() => {
    if (selected === null || typeof svc?.fetchAtomicModelAlone !== "function") return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setModel(null);
    svc.fetchAtomicModelAlone(projectId, protocolId, outputName, selected || null)
      .then((data) => {
        if (!cancelled) setModel(data);
      })
      .catch((reason: any) => {
        if (!cancelled) setError(reason?.message || "The atomic model could not be read");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [svc, projectId, protocolId, outputName, selected]);

  if (withMap && model?.map) {
    return (
      <Box sx={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
        <Box sx={{ px: 1.5, py: 1, display: "flex", alignItems: "center", gap: 1.5 }}>
          <Button size="small" startIcon={<ArrowLeft size={16} />} onClick={() => setWithMap(false)} sx={{ fontSize: 13.5 }}>
            The model alone
          </Button>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13.5 }}>
            {`${model.fileName} over its map (#${model.map.protocolId} · ${model.map.outputName})`}
          </Typography>
        </Box>
        <Divider />
        <Box sx={{ flex: 1, minHeight: 0 }}>
          <VolumeViewer
            projectId={projectId}
            protocolId={model.map.protocolId}
            outputName={model.map.outputName}
            initialAtomicModel={{ protocolId: String(protocolId), outputName, itemId: model.itemId }}
          />
        </Box>
      </Box>
    );
  }

  const tooManyBonds = !!model && style.representation === "sticks" && (model.bondsOmitted || model.bonds.length / 2 > MAX_DRAWN_BONDS);
  const showList = (models?.length ?? 0) > 1;

  return (
    <Box sx={{ display: "flex", height: "100%", minHeight: 0 }}>
      {showList && (
        <Box sx={{ width: 240, borderRight: 1, borderColor: "divider", overflowY: "auto", flexShrink: 0 }}>
          <Typography sx={{ px: 2, pt: 1.5, fontSize: 15.5, fontWeight: 500 }}>Models</Typography>
          <Typography color="text.secondary" sx={{ px: 2, pb: 1, fontSize: 13.5 }}>{`${models!.length} item(s)`}</Typography>
          <Divider />
          <List dense disablePadding>
            {models!.map((item) => (
              <ListItemButton
                key={item.itemId ?? "single"}
                selected={(item.itemId ?? "") === selected}
                onClick={() => setSelected(item.itemId ?? "")}
              >
                <ListItemText primary={item.fileName} primaryTypographyProps={{ fontSize: 14, noWrap: true }} />
              </ListItemButton>
            ))}
          </List>
        </Box>
      )}

      <Box sx={{ flex: 1, minWidth: 0, position: "relative", bgcolor: "#e8ecf1" }}>
        {model && <AtomicModelView model={model} style={style} resetViewKey={resetViewKey} onError={setError} />}
        {(loading || models === null) && (
          <Box sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <CircularProgress size={28} />
          </Box>
        )}
        {!loading && error && (
          <Box sx={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", p: 3 }}>
            <Typography color="error" sx={{ fontSize: 14 }}>{error}</Typography>
          </Box>
        )}
      </Box>

      <Box sx={{ width: 280, borderLeft: 1, borderColor: "divider", p: 2, display: "flex", flexDirection: "column", gap: 1.5, flexShrink: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Typography sx={{ fontSize: 15.5, fontWeight: 500 }}>Atomic model</Typography>
          <Button
            size="small"
            aria-label="Reset view"
            onClick={() => setResetViewKey((key) => key + 1)}
            sx={{ minWidth: 0, p: 0.75 }}
          >
            <RotateCcw size={16} />
          </Button>
        </Box>
        {model && (
          <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>
            {`${model.fileName}: ${model.atomCount.toLocaleString("en-US")} atoms in ${model.chains.length} chain` +
              (model.chains.length === 1 ? "" : "s") +
              (model.modelCount > 1 ? `; the first of ${model.modelCount} models is shown.` : ".")}
          </Typography>
        )}
        <Typography sx={{ fontSize: 14 }}>Show</Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={style.representation}
          onChange={(_, value) => value && setStyle({ ...style, representation: value })}
        >
          <ToggleButton value="backbone">backbone</ToggleButton>
          <ToggleButton value="sticks">sticks</ToggleButton>
        </ToggleButtonGroup>
        <Typography sx={{ fontSize: 14 }}>Color</Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={style.colorBy}
          onChange={(_, value) => value && setStyle({ ...style, colorBy: value })}
        >
          <ToggleButton value="chain">chain</ToggleButton>
          <ToggleButton value="element">element</ToggleButton>
          <ToggleButton value="bfactor">b-factor</ToggleButton>
        </ToggleButtonGroup>
        {model && style.colorBy === "bfactor" && <AtomicBFactorLegend model={model} />}
        {tooManyBonds && (
          <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>
            This model is too large to draw every bond: its backbone is shown.
          </Typography>
        )}
        {model && (
          <ExternalViewersBar
            projectId={projectId}
            protocolId={protocolId}
            outputName={outputName}
            objectId={model.itemId ?? undefined}
            objectKind="atomstruct"
          />
        )}
        {model?.map && (
          <>
            <Divider />
            <Button variant="outlined" size="small" onClick={() => setWithMap(true)} sx={{ fontSize: 13.5 }}>
              Show with its map
            </Button>
          </>
        )}
        <Typography color="text.secondary" sx={{ fontSize: 13.5, mt: "auto" }}>
          Drag to turn, wheel to zoom, right drag to move.
        </Typography>
      </Box>
    </Box>
  );
}
