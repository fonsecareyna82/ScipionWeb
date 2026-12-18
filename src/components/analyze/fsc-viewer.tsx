import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  FormControlLabel,
  Paper,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { useTheme as useMuiTheme } from "@mui/material/styles";
import { useProjectService } from "@/ProjectServiceContext";

type Id = string | number;

type FscViewerProps = {
  projectId: Id;
  protocolId: Id;
  outputName: string;
};

type FscRow = {
  label: string;
  resolution: number | null;
  x: number[];
  y: number[];
};

type SeriesPoint = {
  x: number;
  y: number;
};

type SeriesData = {
  key: string;
  label: string;
  color: string;
  resolution0143: number | null;
  points: SeriesPoint[];
};

const palette = [
  "#2563eb",
  "#dc2626",
  "#16a34a",
  "#d97706",
  "#7c3aed",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#0f766e",
];

function getErrorMessage(error: unknown, fallbackMessage: string): string {
  if (typeof error === "object" && error && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallbackMessage;
}

function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toFixed(digits);
}

function formatResolution(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return "—";
  if (value >= 100) return `${value.toFixed(0)} Å`;
  if (value >= 10) return `${value.toFixed(1)} Å`;
  return `${value.toFixed(2)} Å`;
}

function formatTickLabel(x: number): string {
  if (!Number.isFinite(x) || x <= 0) return "";
  const resolution = 1 / x;
  if (!Number.isFinite(resolution) || resolution > 999) return "";
  return resolution.toFixed(1);
}

function normalizeFscRowsPayload(payload: unknown): {
  rows: FscRow[];
  threshold: number;
} {
  const fallbackThreshold = 0.143;

  const rawRows = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { rows?: unknown[] } | null)?.rows)
      ? ((payload as { rows?: unknown[] }).rows ?? [])
      : [];

  const threshold =
    typeof (payload as { threshold?: unknown } | null)?.threshold === "number" &&
      Number.isFinite((payload as { threshold?: number }).threshold)
      ? Number((payload as { threshold?: number }).threshold)
      : fallbackThreshold;

  const rows: FscRow[] = rawRows
    .map((item, index) => {
      const labelRaw =
        typeof (item as { label?: unknown } | null)?.label === "string"
          ? String((item as { label?: string }).label)
          : `FSC ${index + 1}`;

      const resolutionRaw = (item as { resolution?: unknown } | null)?.resolution;
      const resolution =
        typeof resolutionRaw === "number" &&
          Number.isFinite(resolutionRaw) &&
          resolutionRaw > 0
          ? resolutionRaw
          : null;

      const xRaw = Array.isArray((item as { x?: unknown[] } | null)?.x)
        ? ((item as { x?: unknown[] }).x ?? [])
        : [];
      const yRaw = Array.isArray((item as { y?: unknown[] } | null)?.y)
        ? ((item as { y?: unknown[] }).y ?? [])
        : [];

      const n = Math.min(xRaw.length, yRaw.length);
      const x: number[] = [];
      const y: number[] = [];

      for (let i = 0; i < n; i += 1) {
        const xv = Number(xRaw[i]);
        const yv = Number(yRaw[i]);
        if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
        x.push(xv);
        y.push(yv);
      }

      if (!x.length) return null;

      return {
        label: labelRaw.trim() || `FSC ${index + 1}`,
        resolution,
        x,
        y,
      } satisfies FscRow;
    })
    .filter((item): item is FscRow => item !== null);

  return { rows, threshold };
}

function buildSeries(rows: FscRow[]): SeriesData[] {
  return rows
    .map((row, index) => {
      const n = Math.min(row.x.length, row.y.length);
      const points: SeriesPoint[] = [];

      for (let i = 0; i < n; i += 1) {
        const x = Number(row.x[i]);
        const y = Number(row.y[i]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        points.push({ x, y });
      }

      points.sort((a, b) => a.x - b.x);

      return {
        key: `${index}-${row.label}`,
        label: row.label,
        color: palette[index % palette.length],
        resolution0143: row.resolution,
        points,
      } satisfies SeriesData;
    })
    .filter((series) => series.points.length > 0);
}

function buildPolyline(
  points: SeriesPoint[],
  mapX: (x: number) => number,
  mapY: (y: number) => number,
): string {
  return points.map((point) => `${mapX(point.x)},${mapY(point.y)}`).join(" ");
}

function buildTicks(minValue: number, maxValue: number, count: number): number[] {
  if (!Number.isFinite(minValue) || !Number.isFinite(maxValue)) return [];
  if (minValue === maxValue) return [minValue];

  const ticks: number[] = [];
  const step = (maxValue - minValue) / Math.max(1, count - 1);

  for (let index = 0; index < count; index += 1) {
    ticks.push(minValue + step * index);
  }

  return ticks;
}

function buildFscTicks(minValue: number, maxValue: number, step = 0.2): number[] {
  const ticks: number[] = [];
  const first = Math.ceil(minValue / step - 1e-9);
  const last = Math.floor(maxValue / step + 1e-9);
  for (let index = first; index <= last; index += 1) {
    ticks.push(Number((index * step).toFixed(3)));
  }
  return ticks;
}

function truncateLabel(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, Math.max(1, maxChars - 1))}…` : text;
}

// Plot size in real pixels, so the text is never stretched with the window
function useElementSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      if (width > 0 && height > 0) setSize({ width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}

function estimateThresholdCrossingFrequency(
  points: SeriesPoint[],
  threshold: number,
): number | null {
  if (points.length < 2) return null;

  for (let index = 1; index < points.length; index += 1) {
    const prev = points[index - 1];
    const curr = points[index];

    const prevDelta = prev.y - threshold;
    const currDelta = curr.y - threshold;

    if (prevDelta === 0) return prev.x;
    if (currDelta === 0) return curr.x;

    if ((prevDelta > 0 && currDelta < 0) || (prevDelta < 0 && currDelta > 0)) {
      const denom = curr.y - prev.y;
      if (!Number.isFinite(denom) || denom === 0) return curr.x;
      const t = (threshold - prev.y) / denom;
      return prev.x + t * (curr.x - prev.x);
    }
  }

  return null;
}

function getDisplayedResolution(series: SeriesData, threshold: number): number | null {
  if (Math.abs(threshold - 0.143) < 1e-9 && series.resolution0143) {
    return series.resolution0143;
  }

  const frequency = estimateThresholdCrossingFrequency(series.points, threshold);
  if (frequency == null || !Number.isFinite(frequency) || frequency <= 0) return null;
  return 1 / frequency;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

async function svgToPngBlob(svgElement: SVGSVGElement, outWidth = 2000): Promise<Blob> {
  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgElement);

  const viewBox = svgElement.viewBox.baseVal;
  const sourceWidth = viewBox?.width || 1000;
  const sourceHeight = viewBox?.height || 520;
  const outHeight = Math.round((outWidth / sourceWidth) * sourceHeight);

  const svgBlob = new Blob([svgString], {
    type: "image/svg+xml;charset=utf-8",
  });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Failed to render SVG"));
      img.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = outWidth;
    canvas.height = outHeight;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas context is not available");
    }

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outWidth, outHeight);
    ctx.drawImage(image, 0, 0, outWidth, outHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((value) => resolve(value), "image/png");
    });

    if (!blob) {
      throw new Error("Failed to create PNG blob");
    }

    return blob;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

function FscPlot({
  svgRef,
  seriesList,
  visibleKeys,
  threshold0143,
  show0143,
}: {
  svgRef: RefObject<SVGSVGElement | null>;
  seriesList: SeriesData[];
  visibleKeys: Set<string>;
  threshold0143: number;
  show0143: boolean;
}) {

  const theme = useMuiTheme();
  const plotBg = theme.palette.background.paper;
  const gridColor = theme.palette.divider;
  const textColor = theme.palette.text.secondary;
  const axisColor = theme.palette.text.primary;
  const primaryColor = theme.palette.primary.main;

  const boxRef = useRef<HTMLDivElement | null>(null);
  const measured = useElementSize(boxRef);
  const width = Math.max(480, measured?.width ?? 1000);
  const height = Math.max(320, measured?.height ?? 520);
  const visibleSeries = seriesList.filter((series) => visibleKeys.has(series.key));

  // The legend goes under the plot (never over a curve), in up to two columns
  const fontSize = 13.5;
  const legendItemHeight = 21;
  const legendColumns = width >= 760 && visibleSeries.length > 1 ? 2 : 1;
  const legendRows = Math.ceil(visibleSeries.length / legendColumns);
  const legendBlock = legendRows ? legendRows * legendItemHeight + 8 : 0;
  const margin = { top: 24, right: 24, bottom: 58 + legendBlock, left: 70 };
  const innerWidth = width - margin.left - margin.right;
  const innerHeight = height - margin.top - margin.bottom;
  const legendColumnWidth = innerWidth / legendColumns;
  const domainSeries = visibleSeries.length ? visibleSeries : seriesList;

  const allX = domainSeries.flatMap((series) => series.points.map((point) => point.x));
  const allY = domainSeries.flatMap((series) => series.points.map((point) => point.y));

  const minX = Math.min(...allX);
  const maxX = Math.max(...allX);

  const domainXMin = Number.isFinite(minX) ? minX : 0;
  const domainXMax = Number.isFinite(maxX) && maxX > domainXMin ? maxX : domainXMin + 1;

  const rawMinY = allY.length ? Math.min(...allY) : 0;
  const rawMaxY = allY.length ? Math.max(...allY) : 1;

  // Round limits (0.1 steps); anything outside is clipped, not drawn off the plot
  const domainYMin = rawMinY < 0 ? Math.max(-0.4, Math.floor(rawMinY * 10) / 10) : 0;
  const domainYMax = rawMaxY > 1 ? Math.min(1.4, Math.ceil(rawMaxY * 10) / 10) : 1;

  const mapX = (x: number) =>
    margin.left + ((x - domainXMin) / (domainXMax - domainXMin)) * innerWidth;

  const mapY = (y: number) =>
    margin.top + (1 - (y - domainYMin) / (domainYMax - domainYMin)) * innerHeight;

  const xTicks = buildTicks(domainXMin, domainXMax, Math.max(4, Math.min(9, Math.round(innerWidth / 130))));
  const yTicks = buildFscTicks(domainYMin, domainYMax);

  const legendMaxChars = Math.max(12, Math.floor((legendColumnWidth - 44) / 7.4));
  const legendLines = visibleSeries.map((series) =>
    truncateLabel(`${series.label} (${formatResolution(getDisplayedResolution(series, threshold0143))})`, legendMaxChars),
  );
  const legendTop = height - legendBlock;
  const clipId = "fsc-plot-area";

  return (
    <Box ref={boxRef} sx={{ width: "100%", height: "100%", minHeight: 420 }}>
      <svg
        ref={svgRef}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        style={{ display: "block", width: "100%", height: "100%" }}
        fontFamily={theme.typography.fontFamily}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={margin.left} y={margin.top} width={innerWidth} height={innerHeight} />
          </clipPath>
        </defs>

        <rect x={0} y={0} width={width} height={height} fill={plotBg} />

        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={margin.left}
              y1={mapY(tick)}
              x2={width - margin.right}
              y2={mapY(tick)}
              stroke={gridColor}
              strokeDasharray="3 3"
            />
            <text
              x={margin.left - 10}
              y={mapY(tick) + 4.5}
              fontSize={fontSize}
              textAnchor="end"
              fill={textColor}
            >
              {tick.toFixed(1)}
            </text>
          </g>
        ))}

        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line
              x1={mapX(tick)}
              y1={margin.top}
              x2={mapX(tick)}
              y2={height - margin.bottom}
              stroke={gridColor}
              strokeDasharray="3 3"
            />
            <text
              x={mapX(tick)}
              y={height - margin.bottom + 21}
              fontSize={fontSize}
              textAnchor="middle"
              fill={textColor}
            >
              {formatTickLabel(tick)}
            </text>
          </g>
        ))}

        <line
          x1={margin.left}
          y1={height - margin.bottom}
          x2={width - margin.right}
          y2={height - margin.bottom}
          stroke={axisColor}
          strokeWidth="1.5"
        />
        <line
          x1={margin.left}
          y1={margin.top}
          x2={margin.left}
          y2={height - margin.bottom}
          stroke={axisColor}
          strokeWidth="1.5"
        />

        {show0143 && (
          <>
            <line
              x1={margin.left}
              y1={mapY(threshold0143)}
              x2={width - margin.right}
              y2={mapY(threshold0143)}
              stroke={primaryColor}
              strokeWidth="1.5"
              strokeDasharray="8 6"
            />
            <text
              x={width - margin.right - 6}
              y={mapY(threshold0143) - 6}
              fontSize={fontSize}
              textAnchor="end"
              fill={primaryColor}
            >
              {threshold0143.toFixed(3)}
            </text>
          </>
        )}

        <g clipPath={`url(#${clipId})`}>
          {visibleSeries.map((series) => (
            <polyline
              key={series.key}
              fill="none"
              stroke={series.color}
              strokeWidth="1.75"
              strokeLinejoin="round"
              points={buildPolyline(series.points, mapX, mapY)}
            />
          ))}
        </g>

        {visibleSeries.map((series, index) => {
          const column = index % legendColumns;
          const row = Math.floor(index / legendColumns);
          return (
            <g
              key={`legend-${series.key}`}
              transform={`translate(${margin.left + column * legendColumnWidth}, ${legendTop + row * legendItemHeight + 14})`}
            >
              {legendLines[index].endsWith("…") && <title>{series.label}</title>}
              <line x1={0} y1={-5} x2={20} y2={-5} stroke={series.color} strokeWidth="2.5" />
              <text x={28} y={0} fontSize={fontSize} fill={axisColor}>
                {legendLines[index]}
              </text>
            </g>
          );
        })}

        <text
          x={(margin.left + width - margin.right) / 2}
          y={height - margin.bottom + 46}
          fontSize={14}
          textAnchor="middle"
          fill={axisColor}
        >
          Resolution (Å)
        </text>

        <text
          transform={`translate(20 ${(margin.top + height - margin.bottom) / 2}) rotate(-90)`}
          fontSize={14}
          textAnchor="middle"
          fill={axisColor}
        >
          FSC
        </text>
      </svg>
    </Box>
  );
}

function FscViewer({ projectId, protocolId, outputName }: FscViewerProps) {
  const svc = useProjectService();

  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<FscRow[]>([]);
  const [threshold0143, setThreshold0143] = useState(0.143);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        setLoading(true);
        setErrorMessage(null);

        const payload = await svc.fetchFscRows(projectId, protocolId, outputName);
        const normalized = normalizeFscRowsPayload(payload);

        if (cancelled) return;

        setRows(normalized.rows);
        setThreshold0143(normalized.threshold);
      } catch (error) {
        if (cancelled) return;
        setRows([]);
        setThreshold0143(0.143);
        setErrorMessage(getErrorMessage(error, "Failed to load FSC rows."));
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [svc, projectId, protocolId, outputName]);

  if (loading) {
    return (
      <Box sx={{ height: "100%", display: "grid", placeItems: "center" }}>
        <Stack spacing={1} alignItems="center">
          <CircularProgress size={28} />
          <Typography variant="body2" color="text.secondary">
            Loading FSC viewer...
          </Typography>
        </Stack>
      </Box>
    );
  }

  if (errorMessage) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">{errorMessage}</Alert>
      </Box>
    );
  }

  return <FscCurvesView rows={rows} threshold={threshold0143} exportName={outputName || "fsc"} />;
}

type FscCurvesViewProps = {
  /** Curves as the API sends them: label, resolution and x (1/Å) / y values. */
  rows: unknown;
  threshold: number;
  /** File name stem for the SVG/PNG exports. */
  exportName: string;
};

/** The interactive FSC plot for curves already at hand (an output, or what a viewer produced). */
export function FscCurvesView({ rows: rawRows, threshold, exportName }: FscCurvesViewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const { rows, threshold: threshold0143 } = useMemo(
    () => normalizeFscRowsPayload({ rows: rawRows, threshold }),
    [rawRows, threshold],
  );
  const [show0143, setShow0143] = useState(true);
  const [hiddenKeys, setHiddenKeys] = useState<string[]>([]);
  const [downloading, setDownloading] = useState<"png" | "svg" | null>(null);

  const seriesList = useMemo(() => buildSeries(rows), [rows]);

  useEffect(() => {
    setHiddenKeys((current) =>
      current.filter((key) => seriesList.some((series) => series.key === key)),
    );
  }, [seriesList]);

  const visibleKeys = useMemo(() => {
    const hidden = new Set(hiddenKeys);
    return new Set(
      seriesList.filter((series) => !hidden.has(series.key)).map((series) => series.key),
    );
  }, [hiddenKeys, seriesList]);

  const totalPoints = useMemo(() => {
    return rows.reduce((acc, row) => acc + Math.min(row.x.length, row.y.length), 0);
  }, [rows]);

  const visibleCount = visibleKeys.size;

  const estimates = useMemo(() => {
    return seriesList.map((series) => ({
      key: series.key,
      label: series.label,
      color: series.color,
      at0143: getDisplayedResolution(series, threshold0143),
      resolution0143: series.resolution0143,
      points: series.points.length,
      visible: visibleKeys.has(series.key),
    }));
  }, [seriesList, threshold0143, visibleKeys]);

  const toggleSeries = useCallback((key: string) => {
    setHiddenKeys((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key],
    );
  }, []);

  const showAll = useCallback(() => {
    setHiddenKeys([]);
  }, []);

  const hideAll = useCallback(() => {
    setHiddenKeys(seriesList.map((series) => series.key));
  }, [seriesList]);

  const showOnly = useCallback((key: string) => {
    setHiddenKeys(seriesList.filter((series) => series.key !== key).map((series) => series.key));
  }, [seriesList]);

  const downloadSvg = useCallback(async () => {
    if (!svgRef.current) return;

    try {
      setDownloading("svg");
      const serializer = new XMLSerializer();
      const svgString = serializer.serializeToString(svgRef.current);
      const blob = new Blob([svgString], {
        type: "image/svg+xml;charset=utf-8",
      });
      downloadBlob(blob, `${exportName}-plot.svg`);
    } finally {
      setDownloading(null);
    }
  }, [exportName]);

  const downloadPng = useCallback(async () => {
    if (!svgRef.current) return;

    try {
      setDownloading("png");
      const blob = await svgToPngBlob(svgRef.current, 2200);
      downloadBlob(blob, `${exportName}-plot.png`);
    } finally {
      setDownloading(null);
    }
  }, [exportName]);

  if (!rows.length) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="info">No FSC curves were returned for this output.</Alert>
      </Box>
    );
  }

  if (!seriesList.length) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="warning">The FSC rows could not be plotted.</Alert>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        height: "100%",
        minHeight: 0,
        display: "grid",
        gridTemplateColumns: { xs: "1fr", lg: "1fr 340px" },
        gap: 1.5,
        p: 1.5,
        bgcolor: "background.default",
      }}
    >
      <Paper
        variant="outlined"
        sx={{
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            px: 1.5,
            py: 1.25,
            borderBottom: "1px solid",
            borderColor: "divider",
            display: "flex",
            flexWrap: "wrap",
            gap: 1,
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mr: 1 }}>
              FSC curves
            </Typography>

            <Chip size="small" label={`${visibleCount}/${seriesList.length} visible`} />
            <Chip size="small" label={`${totalPoints} points`} />
            <Chip size="small" variant="outlined" label={`Threshold ${threshold0143.toFixed(3)}`} />
          </Stack>

          <Stack direction="row" spacing={1}>
            <Button size="small" variant="outlined" onClick={downloadSvg} disabled={downloading !== null}>
              {downloading === "svg" ? "Exporting..." : "SVG"}
            </Button>
            <Button size="small" variant="outlined" onClick={downloadPng} disabled={downloading !== null}>
              {downloading === "png" ? "Exporting..." : "PNG"}
            </Button>
          </Stack>
        </Box>

        <Box sx={{ flex: 1, minHeight: 420, p: 1 }}>
          <FscPlot
            svgRef={svgRef}
            seriesList={seriesList}
            visibleKeys={visibleKeys}
            threshold0143={threshold0143}
            show0143={show0143}
          />
        </Box>
      </Paper>

      <Paper
        variant="outlined"
        sx={{
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        <Box sx={{ p: 1.5, borderBottom: "1px solid", borderColor: "divider" }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Controls
          </Typography>
        </Box>

        <Box sx={{ p: 1.5, overflow: "auto", minHeight: 0 }}>
          <Stack spacing={1.5}>
            <FormControlLabel
              control={
                <Switch
                  checked={show0143}
                  onChange={(event) => setShow0143(event.target.checked)}
                />
              }
              label={`Show ${threshold0143.toFixed(3)} threshold`}
            />

            <Stack direction="row" spacing={1}>
              <Button size="small" variant="outlined" onClick={showAll}>
                Show all
              </Button>
              <Button size="small" variant="outlined" onClick={hideAll}>
                Hide all
              </Button>
            </Stack>

            <Divider />

            <Stack spacing={1}>
              {estimates.map((item) => (
                <Paper
                  key={item.key}
                  variant="outlined"
                  sx={{
                    p: 1,
                    borderRadius: 1.5,
                    bgcolor: item.visible ? "background.paper" : "action.hover",
                  }}
                >
                  <Stack spacing={1}>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Box
                        sx={{
                          width: 10,
                          height: 10,
                          borderRadius: "999px",
                          bgcolor: item.color,
                          flex: "0 0 auto",
                        }}
                      />
                      <Typography
                        variant="body2"
                        sx={{ fontWeight: 700, flex: 1, minWidth: 0 }}
                        noWrap
                        title={item.label}
                      >
                        {item.label}
                      </Typography>
                    </Stack>

                    <Stack direction="row" spacing={1} flexWrap="wrap">
                      <Chip size="small" label={formatResolution(item.at0143)} />
                      <Chip size="small" variant="outlined" label={`${item.points} pts`} />
                    </Stack>

                    <Stack direction="row" spacing={1} alignItems="center">
                      <FormControlLabel
                        sx={{ m: 0 }}
                        control={
                          <Switch
                            checked={item.visible}
                            onChange={() => toggleSeries(item.key)}
                            size="small"
                          />
                        }
                        label={
                          <Typography variant="caption">
                            {item.visible ? "Visible" : "Hidden"}
                          </Typography>
                        }
                      />
                      <Button
                        size="small"
                        variant="text"
                        onClick={() => showOnly(item.key)}
                      >
                        Only
                      </Button>
                    </Stack>
                  </Stack>
                </Paper>
              ))}
            </Stack>

            <Typography variant="caption" color="text.secondary">
              X axis is always displayed as resolution (Å), while the plot spacing still uses the original spatial frequency values.
            </Typography>
          </Stack>
        </Box>
      </Paper>
    </Box>
  );
}

export default memo(FscViewer);