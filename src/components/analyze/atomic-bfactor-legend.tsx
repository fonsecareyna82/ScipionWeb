import { Box, Typography } from "@mui/material";
import { colormapCssGradient } from "./mesh-render-style";
import { BFACTOR_COLORMAP, atomicBFactorRange, type MeshAtomicModel } from "./atomic-model-render";

/** The colors of the B-factors of a model, from the lowest (blue) to the highest (red); the few atoms beyond
 * the ends take the end colors. */
export default function AtomicBFactorLegend({ model }: { model: Pick<MeshAtomicModel, "bFactors"> }) {
  const range = atomicBFactorRange(model);
  if (!range) {
    return (
      <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>
        This model has no B-factors.
      </Typography>
    );
  }
  const format = (value: number) => (Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(1));
  return (
    <Box aria-label="B-factor colors">
      <Box sx={{ height: 10, borderRadius: 1, background: colormapCssGradient(BFACTOR_COLORMAP) }} />
      <Box sx={{ display: "flex", justifyContent: "space-between", mt: 0.5 }}>
        <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>{`≤ ${format(range[0])} Å²`}</Typography>
        <Typography color="text.secondary" sx={{ fontSize: 13.5 }}>{`≥ ${format(range[1])} Å²`}</Typography>
      </Box>
    </Box>
  );
}
