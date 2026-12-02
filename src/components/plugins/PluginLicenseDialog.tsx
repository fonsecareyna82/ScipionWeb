// Before installing a plugin whose installer would ask at a terminal (accept a license), the web asks here: the
// license is read on its owner's page and accepted with a tick; programs the server lacks are told, and then the
// installation cannot start. useInstallRequirements asks only for the plugins that need it.
import { useCallback, useRef, useState } from "react";
import { Box, Checkbox, FormControlLabel, Link, Typography } from "@mui/material";
import { FileText } from "lucide-react";

import DialogFrame, { DialogButton, DIALOG_TEXT } from "@/components/ui/DialogFrame";
import { fetchPluginInstallRequirements, type PluginInstallRequirements } from "@/api/plugins";

export type InstallAnswers = { acceptLicense?: boolean };

type Asking = { name: string; requirements: PluginInstallRequirements; resolve: (answers: InstallAnswers | null) => void };

export function PluginLicenseDialog({ name, requirements, onAnswer }: {
  name: string;
  requirements: PluginInstallRequirements;
  onAnswer: (answers: InstallAnswers | null) => void;
}) {
  const [accepted, setAccepted] = useState(false);
  const missing = requirements.missingPrograms;
  return (
    <DialogFrame icon={<FileText size={20} />} title={`Install ${name}`}
      subtitle="Its installation needs your answer first" onClose={() => onAnswer(null)}
      actions={<>
        <DialogButton onClick={() => onAnswer(null)}>Cancel</DialogButton>
        <DialogButton kind="primary" disabled={!accepted || missing.length > 0}
          onClick={() => onAnswer({ acceptLicense: true })}>Install</DialogButton>
      </>}>
      <Box sx={{ fontSize: DIALOG_TEXT.body }}>
        {requirements.license && (
          <>
            <Typography sx={{ fontSize: DIALOG_TEXT.body }}>
              It downloads a program whose license you must accept before it is installed on this server.
            </Typography>
            <Typography sx={{ fontSize: DIALOG_TEXT.body, mt: 1.5 }}>
              Read it: <Link href={requirements.license.url} target="_blank" rel="noopener noreferrer">
                {requirements.license.title}</Link>
            </Typography>
            <FormControlLabel sx={{ mt: 1.5 }}
              control={<Checkbox checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />}
              label={<Typography sx={{ fontSize: DIALOG_TEXT.body }}>I have read and accept the license</Typography>} />
            <Typography sx={{ fontSize: DIALOG_TEXT.note, color: "text.secondary", mt: 0.5 }}>
              Your acceptance is recorded with your name and the date.
            </Typography>
          </>
        )}
        {missing.length > 0 && (
          <Typography sx={{ fontSize: DIALOG_TEXT.body, mt: 2, color: "error.main" }}>
            This server lacks what the installation needs: {missing.join(", ")}. Ask an administrator to install
            it first.
          </Typography>
        )}
      </Box>
    </DialogFrame>
  );
}

/** ask(pipName, name) resolves to the answers to install with, or null when the user cancelled. Plugins that need
 * nothing are not asked (and a failure to read what they need lets the installation tell it). */
export function useInstallRequirements() {
  const [asking, setAsking] = useState<Asking | null>(null);
  const askingRef = useRef<Asking | null>(null);

  const ask = useCallback(async (pipName: string, name?: string): Promise<InstallAnswers | null> => {
    let requirements: PluginInstallRequirements;
    try {
      requirements = await fetchPluginInstallRequirements(pipName);
    } catch {
      return {};
    }
    if (!requirements.needsLicense && requirements.missingPrograms.length === 0) return {};
    return new Promise<InstallAnswers | null>((resolve) => {
      const next = { name: name || pipName, requirements, resolve };
      askingRef.current = next;
      setAsking(next);
    });
  }, []);

  const answer = useCallback((answers: InstallAnswers | null) => {
    askingRef.current?.resolve(answers);
    askingRef.current = null;
    setAsking(null);
  }, []);

  const dialog = asking ? (
    <PluginLicenseDialog key={asking.name} name={asking.name} requirements={asking.requirements} onAnswer={answer} />
  ) : null;

  // isAsking: another modal dialog steps aside meanwhile (two modal dialogs block each other's clicks)
  return { ask, dialog, isAsking: asking !== null };
}
