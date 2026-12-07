import { Box, Typography } from "@mui/material";

/** What one option of a viewer does: a short text, then one line per choice when there are choices. */
export type HelpEntry = { title: string; text?: string; options?: Array<[string, string]>; note?: string };

// The help of one option: what it does, then each choice in bold with what it means
export function HelpContent({ entry, showTitle = true }: { entry?: HelpEntry; showTitle?: boolean }) {
  if (!entry) return <Typography sx={{ fontSize: 14 }}>No help available.</Typography>;
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {showTitle && <Typography sx={{ fontSize: 15.5, fontWeight: 600 }}>{entry.title}</Typography>}
      {entry.text && <Typography sx={{ fontSize: 14, lineHeight: 1.5 }}>{entry.text}</Typography>}
      {entry.options && (
        <Box component="ul" sx={{ m: 0, pl: 2.25, display: "flex", flexDirection: "column", gap: 0.5 }}>
          {entry.options.map(([name, text]) => (
            <Typography component="li" key={name} sx={{ fontSize: 14, lineHeight: 1.5 }}>
              <Box component="strong" sx={{ fontWeight: 600 }}>{name}</Box>: {text}
            </Typography>
          ))}
        </Box>
      )}
      {entry.note && (
        <Typography color="text.secondary" sx={{ fontSize: 13.5, lineHeight: 1.5 }}>{entry.note}</Typography>
      )}
    </Box>
  );
}
