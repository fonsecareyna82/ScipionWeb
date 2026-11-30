// src/components/projects/FinalResultSubmenu.tsx
// The "Final result" submenu of a protocol (graph card dropdown and its context menu): one check per output, to mark
// it as one of the project's final results or no longer.
import { Check, Star } from "lucide-react";

import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ContextMenuItem,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";

const PRIMITIVES = {
  dropdown: { Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent,
              Item: DropdownMenuItem },
  context: { Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent,
             Item: ContextMenuItem },
} as const;

type MenuSelectEvent = { preventDefault: () => void; stopPropagation?: () => void };

type Props = {
  kind: "dropdown" | "context";
  /** The protocol's outputs, by name. */
  outputs: string[];
  /** The ones marked as final results. */
  marked: string[];
  onToggle: (outputName: string, marked: boolean) => void;
  contentClassName?: string;
};

export default function FinalResultSubmenu({ kind, outputs, marked, onToggle, contentClassName }: Props) {
  const P = PRIMITIVES[kind] as typeof PRIMITIVES["dropdown"];
  return (
    <P.Sub>
      <P.SubTrigger>
        <span className="inline-flex items-center gap-2">
          <Star className="size-4" />
          <span>Final result</span>
        </span>
      </P.SubTrigger>
      <P.SubContent className={["min-w-[13rem] max-w-[20rem]", contentClassName].filter(Boolean).join(" ")}
                    sideOffset={8}>
        {outputs.map((name) => {
          const isMarked = marked.includes(name);
          return (
            <P.Item
              key={name}
              role="menuitemcheckbox"
              aria-checked={isMarked}
              onSelect={(event: MenuSelectEvent) => {
                // Stay open, so several outputs can be marked in a row
                event.preventDefault();
                event.stopPropagation?.();
                onToggle(name, !isMarked);
              }}
            >
              <span className="flex w-full min-w-0 items-center gap-2">
                <span className="inline-flex size-4 flex-none items-center justify-center">
                  {isMarked ? <Check className="size-4" /> : null}
                </span>
                <span className="truncate">{name}</span>
              </span>
            </P.Item>
          );
        })}
      </P.SubContent>
    </P.Sub>
  );
}
