import { Box, Button, Typography } from "@mui/material";

/** The browser would not give the 3D view the graphics card (its own words vary with the browser). */
export function isGraphicsUnavailable(message: string | null | undefined): boolean {
  return /webgl|graphics context|context could not be created/i.test(message || "");
}

/**
 * Why the 3D view could not be drawn. When the browser refuses the graphics card, it says so in plain words, what
 * to do, and offers the slices, which do without it; any other error is shown as it is.
 */
export function View3dError({ message, onShowSlices }: { message: string; onShowSlices?: () => void }) {
  if (!isGraphicsUnavailable(message)) {
    return (
      <Typography variant="body2" color="error">
        {message}
      </Typography>
    );
  }
  return (
    <Box role="alert" sx={{ maxWidth: 520, px: 3, textAlign: "center", display: "flex", flexDirection: "column", gap: 1.25, alignItems: "center" }}>
      <Typography sx={{ fontSize: 16, fontWeight: 600 }}>This browser cannot draw the 3D view</Typography>
      <Typography sx={{ fontSize: 14.5, color: "text.secondary" }}>
        It is not allowed to use the computer's graphics card: the browser's hardware acceleration may be turned
        off, or it runs on a remote desktop or on a machine without a graphics card.
      </Typography>
      <Typography sx={{ fontSize: 14.5, color: "text.secondary" }}>
        Turn on "Use graphics acceleration" in the browser's settings and restart it, or open this page on another
        computer.
      </Typography>
      {onShowSlices && (
        <Button variant="outlined" size="small" onClick={onShowSlices} sx={{ fontSize: 14, mt: 0.5 }}>
          Show the slices
        </Button>
      )}
      <Typography sx={{ fontSize: 13.5, color: "text.disabled" }}>The browser said: {message}</Typography>
    </Box>
  );
}
