import { useEffect, useMemo, useRef, useState } from "react";
import { Box, ToggleButton, ToggleButtonGroup, Typography } from "@mui/material";
import Plot from "react-plotly.js";

const PLOT_HEIGHT = 240;
const MARKER_COLOR = "#d9480f";

/** The intensity histogram at a fixed height, with an optional line for the level the 3D surface is drawn at. */
export function VolumeHistogramPlot({
  data,
  range,
  marker = null,
}: {
  data: { x: number[]; y: number[]; width: number[] };
  range: [number, number] | null;
  marker?: { value: number; label: string } | null;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 280, height: PLOT_HEIGHT });
  const [scale, setScale] = useState<"linear" | "log">("linear");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const resize = () => {
      const { width, height } = host.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      const next = { width: Math.floor(width), height: Math.floor(height) };
      setSize(previous => previous.width === next.width && previous.height === next.height ? previous : next);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const markerValue = marker && Number.isFinite(marker.value) ? marker.value : null;
  const showMarker = markerValue != null;
  // Built again only when what is drawn changes: a new layout on every render of the viewer would undo
  // what the user picks in the plot toolbar (zoom, pan…)
  const traces = useMemo(
    () => [{ type: "bar" as const, ...data, marker: { color: "#5b7db1" }, hovertemplate: "Intensity %{x:.4g}<br>Count %{y:,}<extra></extra>" }],
    [data],
  );
  const rangeMin = range ? range[0] : null;
  const rangeMax = range ? range[1] : null;
  const layout = useMemo(() => ({
    ...size,
    autosize: false,
    // Keeps the zoom and the tool chosen in the toolbar while the plot updates
    uirevision: "histogram",
    margin: { l: 50, r: 12, t: 28, b: 44 },
    showlegend: false,
    bargap: 0,
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { size: 12 },
    xaxis: { title: { text: "Intensity", standoff: 6 }, range: rangeMin != null && rangeMax != null ? [rangeMin, rangeMax] : undefined, autorange: rangeMin == null, zeroline: false, automargin: true },
    yaxis: { title: { text: "Count", standoff: 6 }, type: scale, rangemode: "tozero" as const, tickformat: "~s", zeroline: false, automargin: true, gridcolor: "#eceff3" },
    shapes: markerValue != null
      ? [{ type: "line" as const, xref: "x" as const, yref: "paper" as const, x0: markerValue, x1: markerValue, y0: 0, y1: 1, line: { color: MARKER_COLOR, width: 2, dash: "dash" as const } }]
      : [],
  }), [size, rangeMin, rangeMax, scale, markerValue]);
  const config = useMemo(() => ({ displaylogo: false, responsive: false }), []);

  return (
    <Box sx={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
        <Typography sx={{ fontSize: 14, fontWeight: 600 }}>Intensity histogram</Typography>
        <ToggleButtonGroup size="small" exclusive value={scale} onChange={(_, value) => value && setScale(value)} aria-label="Histogram count scale">
          <ToggleButton value="linear" sx={{ py: 0.25, fontSize: 13.5, textTransform: "none" }}>Linear</ToggleButton>
          <ToggleButton value="log" sx={{ py: 0.25, fontSize: 13.5, textTransform: "none" }}>Log</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Box ref={hostRef} sx={{ position: "relative", height: PLOT_HEIGHT, minWidth: 0, mt: 1, border: 1, borderColor: "divider", borderRadius: 1, bgcolor: "background.paper" }}>
        <Plot
          data={traces as any}
          layout={layout as any}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
          config={config}
        />
      </Box>
      <Typography color="text.secondary" sx={{ fontSize: 13.5, mt: 1 }}>
        The middle 99% of the voxel values is shown.
      </Typography>
      {showMarker && (
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.5 }}>
          <Box sx={{ width: 18, borderTop: `2px dashed ${MARKER_COLOR}` }} />
          <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>{marker!.label}</Typography>
        </Box>
      )}
    </Box>
  );
}
