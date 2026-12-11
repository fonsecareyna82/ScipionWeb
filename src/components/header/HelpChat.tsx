import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, FileText, History, Trash2, CircleAlert, ExternalLink, MessageCircleQuestionMark, RotateCcw, SendHorizontal,
  SlidersHorizontal, Sparkles, Workflow, X, CheckCircle2, Circle, CircleDashed, CircleMinus, GraduationCap, Hand, Loader2,
  LocateFixed, XCircle } from "lucide-react";
import { fileStem } from "@/utils/save_file";
import SaveToServerDialog from "@/components/files/SaveToServerDialog";

import {
  applyHelpAction, askHelp, deleteConversation, getConversation, saveReport, getHelpChatStatus, listConversations, ASSISTANT_SETTINGS_CHANGED, type HelpActionCard, type HelpAnswer, type HelpCard, type HelpChatStatus,
  type HelpComparisonCard, type HelpLogPlace, type HelpRelaunchMode, type HelpReportCard, type HelpSubsetCard,
  type HelpSubsetCondition, type HelpTemplateCard, type HelpTemplateOptions, type HelpSubworkflowCard, type HelpTagCard,
  type HelpRenameCard, type HelpScheduleCard, type HelpManyCard, type HelpFocusCard, type HelpOpenProjectCard, type HelpNewProjectCard, type HelpWatchCard, type HelpAlertCard, type HelpCleanCard, type HelpAddImportCard, type HelpUnionCard, type HelpResultCard, type HelpShareCard, type HelpShareLevel, type HelpShareMatch, type HelpPluginInstallCard, type HelpPluginUninstallCard,
  type HelpCustomCard, type HelpViewOutputCard,
  type HelpConversationSummary, type HelpTurn, type HelpChatMode, type HelpTutorialCard, type HelpTutorialState,
} from "@/api/helpChat";
import { useNavigate } from "react-router-dom";
import { useOptionalProcessingPlugins } from "@/hooks/useProcessingPlugins";
import { requestFromHelpChat } from "@/utils/help_chat_actions";
import { renderChatMarkdown } from "@/utils/chat_markdown";
import { useHelpFocus } from "@/utils/help_chat_focus";
import { renderRichHelpText } from "@/utils/rich_help_text";

type Message =
  | { id: number; from: "user"; text: string }
  | { id: number; from: "help"; answer?: HelpAnswer; error?: string; waiting?: boolean; earlier?: boolean };

// The newest answer of the chat (the tutor's progress shows open only there)
const LatestAnswer = createContext(true);
// The viewers (3D and all) load only when an output is opened from the chat
const AnalyzeOutputDialog = lazy(() => import("@/components/analyze/analyze-output-dialog"));

// An answer from an earlier conversation: its cards show what was proposed, but nothing can be applied from them
const CardsReadOnly = createContext(false);
// Asking the assistant from a card (e.g. once the plugin a protocol needs is installed)
const AskAgain = createContext<((question: string) => void) | null>(null);

function EarlierNote() {
  return (
    <div className="mt-2 text-gray-500 dark:text-gray-400">
      From an earlier conversation: ask again to do it as things are now.
    </div>
  );
}

// The conversation open, kept in this browser so that a reload goes back to it
const CONVERSATION_KEY = "scipionweb.helpChat.conversation";

function storedConversation(): number | null {
  try {
    const value = Number(window.localStorage.getItem(CONVERSATION_KEY));
    return Number.isInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function storeConversation(id: number | null) {
  try {
    if (id) window.localStorage.setItem(CONVERSATION_KEY, String(id));
    else window.localStorage.removeItem(CONVERSATION_KEY);
  } catch {
    // Nothing kept: the chat still works
  }
}

type SearchCard = Extract<HelpCard, { kind: "protocol" | "param" | "guide" }>;

const STATUS_CLASS: Record<string, string> = {
  failed: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200",
  running: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  launched: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200",
  scheduled: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  aborted: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
  finished: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-200",
};

const BODY = "text-[14.5px] leading-relaxed text-gray-700 dark:text-gray-300";
const LINK_BUTTON = "text-[13.5px] font-medium text-blue-700 hover:underline dark:text-blue-300";
// The first question of the tutor (the user sees it as theirs)
const TUTOR_START = "Guide me step by step";
const EXAMPLES = ["How do I estimate the CTF?", "¿Cómo comparto un proyecto?", "What is the dose filter?"];
// The turns sent to the assistant so it follows the conversation
const HISTORY_TURNS = 12;

function isSearchCard(card: HelpCard): card is SearchCard {
  return card.kind === "protocol" || card.kind === "param" || card.kind === "guide";
}

function titleOf(card: SearchCard) {
  return card.kind === "guide" ? card.title : card.label;
}

function iconOf(card: SearchCard) {
  const Icon = card.kind === "guide" ? BookOpen : card.kind === "param" ? SlidersHorizontal : Workflow;
  return <Icon className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />;
}

// The parts of the documentation, as the published site names them
const DOC_AREAS: Record<string, string> = {
  "user-guide": "User guide", "getting-started": "Getting started", installation: "Installation",
  configuration: "Configuration", operations: "Operations", cli: "Command line", support: "Support",
};

function whereOf(card: SearchCard) {
  if (card.kind === "guide") return `${DOC_AREAS[card.area ?? "user-guide"] ?? "Documentation"} · ${card.page}`;
  if (card.kind === "param") return `Parameter of ${card.protocolLabel}${card.section ? ` · ${card.section}` : ""}`;
  return card.installed === false ? "Protocol · not installed yet" : "Protocol";
}

// Scipion's helmet, the web's own logo (as in the sidebar)
const LOGO = "/images/logo/scipion_icon.png";
const LOGO_WHITE = "/images/logo/scipion_icon_white.png";

function Avatar() {
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <img src={LOGO} alt="" aria-hidden="true" className="h-5 w-5 object-contain dark:hidden" />
      <img src={LOGO_WHITE} alt="" aria-hidden="true" className="hidden h-5 w-5 object-contain dark:block" />
    </div>
  );
}

function HelpBubble({ children, tone = "plain" }: { children: ReactNode; tone?: "plain" | "error" }) {
  return (
    <div className="flex items-start gap-2">
      <Avatar />
      <div className={`min-w-0 max-w-[85%] rounded-2xl rounded-tl-md px-3.5 py-2.5 text-[15px] shadow-sm ${tone === "error"
        ? "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
        : "border border-gray-200 bg-white text-gray-900 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100"}`}>
        {children}
      </div>
    </div>
  );
}

function Typing({ label }: { label: string }) {
  return (
    <div className="flex items-start gap-2" role="status" aria-label={label}>
      <Avatar />
      <div className="flex items-center gap-1 rounded-2xl rounded-tl-md border border-gray-200 bg-white px-4 py-3.5 shadow-sm dark:border-gray-800 dark:bg-gray-900">
        {[0, 150, 300].map((delay) => (
          <span key={delay} className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
                style={{ animationDelay: `${delay}ms` }} />
        ))}
      </div>
    </div>
  );
}

/** The help text of a result: short first, the whole help when asked. */
function CardBody({ card }: { card: SearchCard }) {
  const [open, setOpen] = useState(false);
  const full = card.kind === "protocol" ? card.help : card.kind === "param" ? card.help : card.text;
  const short = card.kind === "protocol" ? card.summary : full;
  const long = card.kind === "protocol" ? full.trim().length > short.trim().length + 20 : full.length > 360;
  return (
    <div className={BODY}>
      {card.kind === "protocol" && open
        ? <div className="space-y-1">{renderRichHelpText(full)}</div>
        : <div className={`${card.kind !== "protocol" && !open && long ? "line-clamp-5" : ""} whitespace-pre-line`}>
            {card.kind === "param" ? renderRichHelpText(short || "This parameter has no help text.")
              : short || "No description."}
          </div>}
      <div className="mt-1 flex flex-wrap gap-x-3">
        {long && (
          <button type="button" className={LINK_BUTTON} onClick={() => setOpen((value) => !value)}>
            {open ? "Show less" : "Read more"}
          </button>
        )}
        {card.kind === "guide" && card.url && (
          <a href={card.url} target="_blank" rel="noreferrer" className={`${LINK_BUTTON} inline-flex items-center gap-1`}>
            Open in the documentation <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  );
}

/** The best result, shown inside the answer. */
function MainResult({ card }: { card: SearchCard }) {
  return (
    <div className="mt-2 rounded-xl bg-gray-50 p-3 dark:bg-gray-800/60">
      <div className="flex items-center gap-1.5 text-[15px] font-semibold text-gray-900 dark:text-gray-100">
        {iconOf(card)}{titleOf(card)}
      </div>
      <div className="mb-1 text-[13.5px] text-gray-500 dark:text-gray-400">{whereOf(card)}</div>
      <CardBody card={card} />
    </div>
  );
}

/** Another result: only its title until it is opened. */
function RelatedResult({ card }: { card: SearchCard }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
              className="flex w-full items-center gap-1.5 px-2.5 py-2 text-left text-[14.5px] text-gray-900 hover:bg-gray-50 dark:text-gray-100 dark:hover:bg-gray-800">
        {iconOf(card)}
        <span className="min-w-0 flex-1 truncate">{titleOf(card)}</span>
        {card.kind === "protocol" && card.installed === false && (
          <span className="shrink-0 text-[13.5px] text-amber-700 dark:text-amber-300">not installed yet</span>
        )}
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
                     aria-hidden="true" />
      </button>
      {open && (
        <div className="border-t border-gray-200 px-2.5 py-2 dark:border-gray-700">
          <div className="mb-1 text-[13.5px] text-gray-500 dark:text-gray-400">{whereOf(card)}</div>
          <CardBody card={card} />
        </div>
      )}
    </div>
  );
}

function LogPlace({ label, place }: { label: string; place?: HelpLogPlace | null }) {
  if (!place?.text) return null;
  return (
    <div className="min-w-0 text-[14px]">
      <span className="font-semibold">{label}: </span>
      <span className="break-words font-mono text-[13.5px]">{place.text}</span>
      {place.line != null && (
        <span className="text-gray-500 dark:text-gray-400"> (line {place.line}{place.channel ? ` of ${place.channel}` : ""})</span>
      )}
    </div>
  );
}

function Failure({ card }: { card: Extract<HelpCard, { kind: "failure" }> }) {
  const { cause, error, command } = card.explained || {};
  return (
    <div className="mt-2 rounded-xl border border-red-200 bg-red-50 p-3 text-gray-900 dark:border-red-900/70 dark:bg-red-950/30 dark:text-gray-100">
      {cause?.title ? (
        <div className="mb-2 flex gap-2">
          <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
          <div className="text-[14.5px]">
            <div className="font-semibold">{cause.title}</div>
            {cause.hint && <div className="mt-0.5">{cause.hint}</div>}
          </div>
        </div>
      ) : (!error?.text && (
        <div className="text-[14.5px]">The logs do not say why. Open the protocol's logs to read them.</div>
      ))}
      <div className="space-y-1">
        <LogPlace label="Error" place={error} />
        <LogPlace label="Command" place={command} />
      </div>
    </div>
  );
}

function Suggestions({ card }: { card: Extract<HelpCard, { kind: "suggestions" }> }) {
  return (
    <div className="mt-2 space-y-1.5">
      {card.items.map((item) => item.installed ? (
        <RelatedResult key={item.className}
                       card={{ kind: "protocol", className: item.className, label: item.label, summary: item.summary,
                               help: item.help }} />
      ) : (
        <div key={item.className}
             className="flex items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-2.5 py-2 text-[14.5px] text-gray-600 dark:border-gray-700 dark:text-gray-400"
             title="An administrator can install it from Plugins">
          <Workflow className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[13px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
            not installed
          </span>
        </div>
      ))}
    </div>
  );
}

function ProtocolList({ card, onAsk }: { card: Extract<HelpCard, { kind: "protocols" }>; onAsk: (q: string) => void }) {
  return (
    <div className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-gray-200 p-1 dark:border-gray-700">
      {card.items.map((item) => (
        <button key={item.protocolId} type="button"
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[14.5px] hover:bg-gray-100 dark:hover:bg-gray-800"
                title={item.status === "failed" ? "Why did it fail?" : "What comes after it?"}
                onClick={() => onAsk(item.status === "failed" ? `Why did #${item.protocolId} fail?`
                  : `What comes after #${item.protocolId}?`)}>
          <span className="w-9 shrink-0 text-right font-mono text-[13.5px] text-gray-500">#{item.protocolId}</span>
          <span className="min-w-0 flex-1 truncate text-gray-900 dark:text-gray-100">{item.label}</span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[13px] font-medium ${STATUS_CLASS[item.status]
            ?? "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300"}`}>{item.status || "?"}</span>
        </button>
      ))}
    </div>
  );
}

function Outputs({ card }: { card: Extract<HelpCard, { kind: "outputs" }> }) {
  return (
    <div className="mt-2 overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700">
      {card.items.map((item) => (
        <div key={item.name}
             className="flex items-center gap-2 border-b border-gray-100 px-2.5 py-2 text-[14.5px] last:border-b-0 dark:border-gray-800">
          <div className="min-w-0 flex-1">
            <div className="truncate text-gray-900 dark:text-gray-100">{item.type}</div>
            <div className="truncate font-mono text-[13.5px] text-gray-500 dark:text-gray-400">{item.name}</div>
          </div>
          {item.size != null && (
            <span className="shrink-0 text-right font-semibold tabular-nums text-gray-900 dark:text-gray-100">
              {item.size.toLocaleString()}
              {item.what && <span className="ml-1 text-[13.5px] font-normal text-gray-500 dark:text-gray-400">{item.what}</span>}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** exponent).toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

const valueText = (value: unknown) => value === true ? "yes" : value === false ? "no" : String(value ?? "");

const MODE_TEXT: Record<HelpRelaunchMode, { title: string; note: string }> = {
  continue: { title: "Continue", note: "keeps what is done and goes on from where it stopped" },
  restart: { title: "Restart", note: "runs it again from the start; its current results are deleted" },
};

/** A proposal of the assistant: what would happen, and nothing until the user applies it. */
type SimpleActionCard = Exclude<HelpActionCard, { action: "template" | "continue" | "subset" | "copyworkflow" | "reset"
  | "deletefrom" | "tag" | "untag" | "rename" | "schedule" | "stopmany" | "relaunchmany" | "newproject" | "watch"
  | "unwatch" | "custom" | "alert" | "unalert" | "cleantmp" | "addimport" | "union" | "share" | "installplugin" | "uninstallplugin" | "markresult"
  | "unmarkresult" }>;

const CARD_BOX = "mt-2 rounded-xl border border-amber-300 bg-amber-50/60 p-3 text-[14.5px] text-gray-900 dark:border-amber-800 dark:bg-amber-950/20 dark:text-gray-100";
const CARD_EYEBROW = "text-[13.5px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300";
const PRIMARY_BUTTON = "rounded-full bg-blue-600 px-3.5 py-1.5 text-[14px] font-medium text-white hover:bg-blue-700 disabled:opacity-50";
const QUIET_BUTTON = "rounded-full px-3.5 py-1.5 text-[14px] font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800";

function shortClass(className: string) {
  return className.replace(/^Prot/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** What applying a chain did: the protocols added and the ones launched now. */
function chainResult(result: { created?: string[]; launched?: string[]; errors?: string[] }) {
  const parts = [];
  if (result.created?.length) parts.push(`Added ${result.created.length} protocols (#${result.created[0]}…#${result.created[result.created.length - 1]}).`);
  parts.push(result.launched?.length ? `Launched now: ${result.launched.map((id) => `#${id}`).join(", ")}; they run as their inputs are ready.` : "Nothing launched now.");
  if (result.errors?.length) parts.push(`Could not launch: ${result.errors.join("; ")}`);
  return parts.join(" ");
}

/** A template to add, whole or from an output of the project: what it links to, where it stops, and its fields. */
function TemplateCard({ card }: { card: HelpTemplateCard }) {
  const readOnly = useContext(CardsReadOnly);
  const [stops, setStops] = useState<Set<string>>(() => new Set(card.steps.filter((step) => step.stop).map((step) => step.id)));
  const [fields, setFields] = useState<Record<string, string>>(
    () => Object.fromEntries(card.fields.map((field) => [field.alias, String(field.value ?? "")])));
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const [launching, setLaunching] = useState(true);
  const blocked = card.missing.length > 0;

  const toggle = (id: string) => setStops((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const apply = async (launch: boolean) => {
    setLaunching(launch);
    setState("applying");
    setError(null);
    try {
      const result = await applyHelpAction({
        action: "template", projectId: card.projectId, protocolId: card.source?.protocolId ?? "", launch,
        templateId: card.templateId, fromOutput: card.source?.output, anchor: card.anchor ?? undefined,
        links: Object.fromEntries(card.links.filter((link) => link.projectRef).map((link) => [link.templateRef, link.projectRef as string])),
        stops: card.steps.filter((step) => stops.has(step.id)).map((step) => step.id),
        ...(card.fields.length ? { fields } : {}),
      });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      setDone(launch ? chainResult(result)
        : `${chainResult({ created: result.created })} Ask me to start it when you want, or launch them from the graph.`);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The template could not be added");
      setState("open");
    }
  };

  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">
        Add {card.templateName}{card.source ? ` from #${card.source.protocolId} ${card.source.label}` : ""}
      </div>
      {card.source && <div className="text-gray-600 dark:text-gray-400">Starting from its {card.source.output}.</div>}
      {card.few && (
        <div className="mt-1.5 rounded-lg bg-amber-100 px-2.5 py-1.5 font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          From here this template adds only {card.steps.length === 1 ? "1 protocol" : `${card.steps.length} protocols`}.
          Ask for the other templates if you expected more.
        </div>
      )}
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}

      {card.links.length > 0 && (
        <div className="mt-2">
          <div className="font-medium">Takes from your project</div>
          <ul className="mt-0.5 space-y-0.5">
            {card.links.map((link) => (
              <li key={link.templateRef} className={link.projectRef ? "" : "text-red-700 dark:text-red-300"}>
                {shortClass(link.templateClass)} {link.templateRef.split(".").slice(1).join(".")}:{" "}
                {link.projectRef
                  ? <><strong>#{link.projectRef.split(".")[0]}</strong> {link.projectLabel}</>
                  : <strong>nothing found</strong>}
              </li>
            ))}
          </ul>
          {blocked && (
            <div className="mt-1 text-red-700 dark:text-red-300">
              Ask the assistant which protocol to use for what is missing.
            </div>
          )}
        </div>
      )}

      {card.fields.length > 0 && (
        <div className="mt-2 space-y-1.5">
          <div className="font-medium">Its values</div>
          {card.fields.map((field) => (
            <label key={field.alias} className="block">
              <span className="text-gray-700 dark:text-gray-300">{field.title}</span>
              <input value={fields[field.alias] ?? ""} disabled={state !== "open"}
                     onChange={(event) => setFields((current) => ({ ...current, [field.alias]: event.target.value }))}
                     className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[14.5px] outline-none focus:border-blue-500 dark:border-gray-700 dark:bg-gray-950" />
            </label>
          ))}
        </div>
      )}

      <div className="mt-2">
        <div className="font-medium">{card.steps.length} protocols. It stops after the ticked ones for you to look:</div>
        <ul className="mt-1 max-h-60 space-y-0.5 overflow-y-auto rounded-lg border border-amber-200 bg-white/70 p-1.5 dark:border-amber-900 dark:bg-gray-950/40">
          {card.steps.map((step) => (
            <li key={step.id}>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={stops.has(step.id)} disabled={state !== "open"}
                       onChange={() => toggle(step.id)} aria-label={`Stop after ${step.label || step.className}`} />
                <span className="min-w-0">
                  {step.label || shortClass(step.className)}
                  {step.keyStep && <span className="ml-1.5 text-[13.5px] text-amber-700 dark:text-amber-300">{step.keyStep}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className="mt-1 text-gray-600 dark:text-gray-400">
          Add: adds them, and nothing runs until you ask. Add and launch: also launches up to the stops; ask me
          to go on when you have looked.
        </div>
      </div>

      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={() => void apply(false)} disabled={state === "applying" || blocked}
                  className="rounded-full border border-blue-300 px-3.5 py-1.5 text-[14px] font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
            {state === "applying" && !launching ? "Adding…" : "Add"}
          </button>
          <button type="button" onClick={() => void apply(true)} disabled={state === "applying" || blocked} className={PRIMARY_BUTTON}>
            {state === "applying" && launching ? "Adding…" : "Add and launch"}
          </button>
          <button type="button" onClick={() => setState("cancelled")} disabled={state === "applying"} className={QUIET_BUTTON}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

const conditionText = (condition: HelpSubsetCondition) => `${condition.column} ${condition.op} ${valueText(condition.value)}`;

/** A subset of an output kept by its values: how many stay, and the name of the new subset. */
function SubsetCard({ card }: { card: HelpSubsetCard }) {
  const readOnly = useContext(CardsReadOnly);
  const [name, setName] = useState(card.name);
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");
  // What applying makes: one subset each (e.g. the classes and their particles)
  const made = [card.makes, ...(card.also ?? []).filter((item) => item !== card.makes)];

  const apply = async () => {
    setState("applying");
    setError(null);
    try {
      const result = await applyHelpAction({
        action: "subset", projectId: card.projectId, protocolId: card.protocolId, outputName: card.outputName,
        table: card.table, conditions: card.conditions, makes: card.makes, name: name.trim() || card.name,
        ...(made.length > 1 ? { alsoMakes: made.slice(1) } : {}),
        ...(card.limit ? { fields: { limit: card.limit, ...(card.sortBy ? { sortBy: card.sortBy,
                                                                            descending: !!card.descending } : {}) } }
          : {}),
      });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      setDone(made.length > 1
        ? `Subsets made (${made.join(", ")}): they keep ${result.kept ?? card.kept} of ${result.total ?? card.total}.`
        : `Subset made: it keeps ${result.kept ?? card.kept} of ${result.total ?? card.total}.`);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The subset could not be made");
      setState("open");
    }
  };

  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Subset of #{card.protocolId} {card.label}, {card.outputName}</div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      {card.conditions.length > 0 && (
        <div className="mt-2">
          <span className="font-medium">Keeps the ones with </span>
          {card.conditions.map((condition, index) => (
            <span key={index}>{index > 0 && " and "}<code className="rounded bg-white/70 px-1 font-mono text-[13.5px] dark:bg-gray-900">{conditionText(condition)}</code></span>
          ))}
        </div>
      )}
      {card.limit ? (
        <div className="mt-2" data-testid="help-subset-limit">
          <span className="font-medium">{card.conditions.length > 0 ? "Of those, only " : "Only "}the first{" "}
            {card.limit.toLocaleString()}</span>
          {card.sortBy ? <span> by <code className="rounded bg-white/70 px-1 font-mono text-[13.5px] dark:bg-gray-900">{card.sortBy}</code>
            {card.descending ? ", highest first" : ", lowest first"}</span> : <span> in their order</span>}
        </div>
      ) : null}
      <div className="mt-1.5 text-[15px] font-semibold">
        Keeps {card.kept.toLocaleString()} of {card.total.toLocaleString()}
        <span className="font-normal text-gray-600 dark:text-gray-400"> ({card.removed.toLocaleString()} left out)</span>
      </div>
      <div className="mt-0.5 text-gray-600 dark:text-gray-400">
        {made.length > 1
          ? <>It makes {made.length} new subsets, one of each: {made.join(", ")}; the output it comes from stays as it is.</>
          : <>It makes a new subset of {card.makes}; the output it comes from stays as it is.</>}
      </div>
      {card.classItems != null && (
        <div className="mt-0.5 text-gray-600 dark:text-gray-400" data-testid="help-subset-items">
          The kept classes hold {card.classItems.toLocaleString()} items.
        </div>
      )}
      <label className="mt-2 block">
        <span className="text-gray-700 dark:text-gray-300">Name of the subset</span>
        <input value={name} disabled={state !== "open"} onChange={(event) => setName(event.target.value)}
               className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[14.5px] outline-none focus:border-blue-500 dark:border-gray-700 dark:bg-gray-950" />
      </label>
      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={() => void apply()} disabled={state === "applying"} className={PRIMARY_BUTTON}>
            {state === "applying" ? "Making it…" : made.length > 1 ? "Create subsets" : "Create subset"}
          </button>
          <button type="button" onClick={() => setState("cancelled")} disabled={state === "applying"} className={QUIET_BUTTON}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** Protocols side by side: the parameters that differ, their outputs and how long they ran. */
function ComparisonCard({ card }: { card: HelpComparisonCard }) {
  const ids = card.protocols.map((protocol) => protocol.protocolId);
  const cell = "border-t border-gray-200 px-2 py-1 align-top dark:border-gray-700";
  return (
    <div className="mt-2 overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700" data-testid="help-comparison">
      <table className="w-full border-collapse text-left text-[13.5px]">
        <thead className="bg-gray-50 dark:bg-gray-800/60">
          <tr>
            <th className="px-2 py-1.5 font-medium text-gray-500 dark:text-gray-400"> </th>
            {card.protocols.map((protocol) => (
              <th key={protocol.protocolId} className="px-2 py-1.5 font-semibold text-gray-900 dark:text-gray-100">
                #{protocol.protocolId}
                <span className="block font-normal text-gray-500 dark:text-gray-400">{protocol.status}
                  {protocol.minutes != null ? ` · ${protocol.minutes} min` : ""}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {card.parameters.map((parameter) => (
            <tr key={parameter.name}>
              <td className={`${cell} text-gray-600 dark:text-gray-400`}>{parameter.label}</td>
              {ids.map((pid) => <td key={pid} className={`${cell} font-medium`}>{parameter.values[pid] || "–"}</td>)}
            </tr>
          ))}
          {card.outputs.filter((output) => ids.some((pid) => output.sizes[pid] != null)).map((output) => (
            <tr key={output.output}>
              <td className={`${cell} text-gray-600 dark:text-gray-400`}>{output.output}</td>
              {ids.map((pid) => <td key={pid} className={`${cell} tabular-nums`}>
                {output.sizes[pid] != null ? output.sizes[pid]!.toLocaleString() : "–"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="border-t border-gray-200 px-2 py-1.5 text-[13.5px] text-gray-500 dark:border-gray-700 dark:text-gray-400">
        {card.parameters.length === 0 ? "Every parameter is the same" : `${card.same} other parameters are the same`}
      </div>
    </div>
  );
}

/** Going on with a chain after a stop: what runs now. */
function ContinueCard({ card }: { card: Extract<HelpActionCard, { action: "continue" }> }) {
  const readOnly = useContext(CardsReadOnly);
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");

  const apply = async () => {
    setState("applying");
    setError(null);
    try {
      const result = await applyHelpAction({ action: "continue", projectId: card.projectId, protocolId: card.protocolId,
                                             chainId: card.chainId });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      setDone(chainResult(result));
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The chain could not go on");
      setState("open");
    }
  };

  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">
        {card.protocolId ? `Go on after #${card.protocolId} ${card.label}` : "Start the chain"}
      </div>
      <div className="text-gray-600 dark:text-gray-400">{card.title}</div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      <div className="mt-2 font-medium">Launches now:</div>
      <ul className="mt-0.5 list-disc space-y-0.5 pl-5">
        {card.next.map((item) => (
          <li key={item.protocolId}>
            #{item.protocolId} {item.label || shortClass(item.className)}
            {item.stop && <span className="ml-1.5 text-[13.5px] text-amber-700 dark:text-amber-300">stops after it</span>}
          </li>
        ))}
      </ul>
      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={() => void apply()} disabled={state === "applying"} className={PRIMARY_BUTTON}>
            {state === "applying" ? "Launching…" : "Launch them"}
          </button>
          <button type="button" onClick={() => setState("cancelled")} disabled={state === "applying"} className={QUIET_BUTTON}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function LaunchChoice({ checked, onChange, disabled, text }: { checked: boolean; onChange: (value: boolean) => void;
                                                               disabled: boolean; text: string }) {
  return (
    <label className="mt-2 flex items-center gap-2">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      <span>{text}</span>
    </label>
  );
}

function CardButtons({ state, applyText, danger = false, disabled = false, onApply, onCancel }: {
  state: "open" | "applying"; applyText: string; danger?: boolean; disabled?: boolean; onApply: () => void;
  onCancel: () => void }) {
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      <button type="button" onClick={onApply} disabled={state === "applying" || disabled}
              className={`rounded-full px-3.5 py-1.5 text-[14px] font-medium text-white disabled:opacity-50 ${danger
                ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}>
        {state === "applying" ? "Applying…" : applyText}
      </button>
      <button type="button" onClick={onCancel} disabled={state === "applying"}
              className="rounded-full px-3.5 py-1.5 text-[14px] font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800">
        Cancel
      </button>
    </div>
  );
}

const SUBWORKFLOW_TEXT = {
  copyworkflow: { title: "Copy", note: "Copies of these protocols, linked among themselves. The originals stay as they are.",
                  apply: "Make the copies" },
  reset: { title: "Reset", note: "Their results are cleared so they can run again. The protocols stay.",
           apply: "Reset" },
  deletefrom: { title: "Delete", note: "They are deleted with their folders and results. They cannot be recovered.",
                apply: "Delete them" },
} as const;

function isSubworkflowCard(card: HelpActionCard): card is HelpSubworkflowCard {
  return card.action === "copyworkflow" || card.action === "reset" || card.action === "deletefrom";
}

/** A protocol with everything depending on it: copied, reset or deleted, exactly the protocols listed. */
function SubworkflowCard({ card }: { card: HelpSubworkflowCard }) {
  const readOnly = useContext(CardsReadOnly);
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [launch, setLaunch] = useState(Boolean(card.launch));
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState("");
  const text = SUBWORKFLOW_TEXT[card.action];
  const count = card.protocols.length;
  const danger = card.action === "deletefrom";
  const losesResults = card.action !== "copyworkflow";
  const lost = card.protocols.flatMap((protocol) => protocol.outputs ?? []);
  const where = `#${card.protocolId}${card.label ? ` ${card.label}` : ""}`;

  const apply = async () => {
    setState("applying");
    setError(null);
    try {
      const result = await applyHelpAction({
        action: card.action, projectId: card.projectId, protocolId: card.protocolId,
        protocolIds: card.protocols.map((protocol) => protocol.protocolId),
        ...(card.action === "copyworkflow" ? { launch } : {}),
        ...(danger ? { confirm: confirm.trim() } : {}),
      });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      setDone(card.action === "copyworkflow"
        ? `${count === 1 ? "Copy" : `${count} copies`} made${result.newProtocolId ? `, starting at #${result.newProtocolId}` : ""}${result.started ? ", and launched" : ""}.`
        : card.action === "reset" ? `${count === 1 ? "Reset" : `${count} protocols reset`}.` : `${count === 1 ? "Deleted" : `${count} protocols deleted`}.`);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The action could not be applied");
      setState("open");
    }
  };

  return (
    <div className={`mt-2 rounded-xl border p-3 text-[14.5px] text-gray-900 dark:text-gray-100 ${danger
      ? "border-red-300 bg-red-50/70 dark:border-red-900 dark:bg-red-950/25"
      : "border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20"}`}
         data-testid="help-action">
      <div className={`text-[13.5px] font-semibold uppercase tracking-wide ${danger
        ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300"}`}>
        {danger ? "Cannot be undone" : "Needs your confirmation"}
      </div>
      <div className="mt-0.5 font-semibold">
        {text.title} {where}{count > 1 ? ` and the ${count - 1} after it` : ""}
      </div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      <div className={`mt-2 ${danger ? "font-semibold" : "text-gray-600 dark:text-gray-400"}`}>{text.note}</div>
      <ul className="mt-1.5 max-h-48 space-y-0.5 overflow-y-auto pl-1">
        {card.protocols.map((protocol) => (
          <li key={protocol.protocolId}>
            <strong>#{protocol.protocolId}</strong> {protocol.label}
            <span className="text-gray-500 dark:text-gray-400"> · {protocol.status || "new"}</span>
            {losesResults && (protocol.outputs ?? []).length > 0 && (
              <span className="block pl-4 text-[13.5px] text-gray-600 dark:text-gray-400">
                {(protocol.outputs ?? []).map((output) => `${output.name}${output.size != null
                  ? `: ${output.size.toLocaleString()} items` : ""}`).join(" · ")}
              </span>
            )}
          </li>
        ))}
      </ul>
      {losesResults && (
        <div className="mt-1.5 text-gray-700 dark:text-gray-300">
          {lost.length === 0 ? "No results are lost." : `${lost.length} result${lost.length === 1 ? "" : "s"} lost.`}
        </div>
      )}
      {card.action === "copyworkflow" && (
        <LaunchChoice checked={launch} onChange={setLaunch} disabled={state !== "open" || readOnly}
                      text="Launch the copies when they are made" />
      )}
      {danger && !readOnly && state !== "done" && (
        <label className="mt-2 block">
          <span className="text-gray-700 dark:text-gray-300">Write how many protocols are deleted (<strong>{count}</strong>) to confirm</span>
          <input value={confirm} onChange={(event) => setConfirm(event.target.value)} disabled={state !== "open"}
                 aria-label={`Write ${count} to confirm`} inputMode="numeric"
                 className="mt-1 block w-32 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-[14.5px] outline-none focus:border-red-500 dark:border-red-800 dark:bg-gray-950" />
        </label>
      )}
      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <CardButtons state={state} danger={danger} onApply={() => void apply()} onCancel={() => setState("cancelled")}
                     applyText={card.action === "copyworkflow" && launch ? "Copy and launch" : text.apply}
                     disabled={danger && confirm.trim() !== String(count)} />
      )}
    </div>
  );
}

/** One protocol's change made with a click: a rename or a schedule. */
function useSimpleApply(card: { projectId: number }) {
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>) => {
    setState("applying");
    setError(null);
    try {
      await action();
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The action could not be applied");
      setState("open");
    }
  };
  return { state, setState, error, run };
}

function CardEnd({ state, error, done, applyText, onApply, onCancel, disabled = false }: {
  state: "open" | "applying" | "done" | "cancelled"; error: string | null; done: string; applyText: string;
  onApply: () => void; onCancel: () => void; disabled?: boolean }) {
  const readOnly = useContext(CardsReadOnly);
  return (
    <>
      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <CardButtons state={state} applyText={applyText} onApply={onApply} onCancel={onCancel} disabled={disabled} />
      )}
    </>
  );
}

/** A new name and/or comment for a protocol, before and after. */
function RenameCard({ card }: { card: HelpRenameCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const where = `#${card.protocolId}${card.label ? ` ${card.label}` : ""}`;
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">
        {card.changes.some((change) => change.field === "name") ? "Rename" : "Change the comment of"} {where}
      </div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      <dl className="mt-2 space-y-1.5">
        {card.changes.map((change) => (
          <div key={change.field}>
            <dt className="font-medium">{change.field === "name" ? "Name" : "Comment"}</dt>
            <dd className="whitespace-pre-wrap">
              {change.from && (
                <span className="block text-gray-500 line-through dark:text-gray-400">{change.from}</span>
              )}
              <strong className="block">{change.to || "(empty)"}</strong>
            </dd>
          </div>
        ))}
      </dl>
      <CardEnd state={state} error={error} done="Done." applyText="Apply" onCancel={() => setState("cancelled")}
               onApply={() => void run(() => applyHelpAction({
                 action: "rename", projectId: card.projectId, protocolId: card.protocolId,
                 renames: card.changes.map((change) => ({ field: change.field, to: change.to })) }))} />
    </div>
  );
}

/** A protocol that starts by itself when the protocols it waits for finish. */
function ScheduleCard({ card }: { card: HelpScheduleCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const where = `#${card.protocolId}${card.label ? ` ${card.label}` : ""}`;
  const pending = card.waitFor.filter((item) => !item.done);
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Start {where} when these finish</div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      <ul className="mt-1.5 space-y-0.5">
        {card.waitFor.map((item) => (
          <li key={item.protocolId}>
            <strong>#{item.protocolId}</strong> {item.label}
            <span className="text-gray-500 dark:text-gray-400"> · {item.done ? "finished already" : item.status || "new"}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 text-gray-600 dark:text-gray-400">
        {pending.length === 0 ? "They finished already: it starts right away. " : "It waits as scheduled, and starts by itself. "}
        It also waits for its own inputs. Stop it to cancel the wait.
      </div>
      <CardEnd state={state} error={error} done="Scheduled." applyText="Schedule it"
               onCancel={() => setState("cancelled")}
               onApply={() => void run(() => applyHelpAction({
                 action: "schedule", projectId: card.projectId, protocolId: card.protocolId,
                 protocolIds: card.waitFor.map((item) => item.protocolId) }))} />
    </div>
  );
}

/** Several protocols stopped or relaunched at once, each as alone; the ones left out are shown. */
function ManyCard({ card }: { card: HelpManyCard }) {
  const readOnly = useContext(CardsReadOnly);
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [restartAll, setRestartAll] = useState(false);
  const [scope, setScope] = useState<"single" | "all" | null>(null);
  const [done, setDone] = useState("");
  const stop = card.action === "stopmany";
  const doing = card.items.filter((item) => item.skip === null);
  const withChildren = doing.filter((item) => (item.children ?? []).length > 0);
  const ids = (list: string[]) => list.map((id) => `#${id}`).join(", ");

  const apply = async () => {
    setState("applying");
    setError(null);
    try {
      const result = await applyHelpAction({
        action: card.action, projectId: card.projectId, protocolId: card.protocolId,
        protocolIds: doing.map((item) => item.protocolId),
        ...(stop ? {} : { mode: restartAll ? "restart" : undefined, scope: scope ?? undefined }) });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      const failed = result.failed ?? [];
      setDone(`${stop ? "Stopped" : "Sent"}: ${ids(result.done ?? [])}.${failed.length
        ? ` Not done: ${failed.map((item) => `#${item.protocolId} (${item.error})`).join("; ")}.` : ""}`);
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The action could not be applied");
      setState("open");
    }
  };

  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">
        {stop ? "Stop" : "Relaunch"} {doing.length === 1 ? "1 protocol" : `${doing.length} protocols`}
      </div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      <ul className="mt-1.5 space-y-0.5">
        {card.items.map((item) => (
          <li key={item.protocolId} className={item.skip ? "text-gray-500 dark:text-gray-400" : ""}>
            <strong>#{item.protocolId}</strong> {item.label}
            <span className="text-gray-500 dark:text-gray-400"> · {item.status || "new"}</span>
            {item.skip ? <span> · left out: {item.skip}</span>
              : item.mode && <span> · {restartAll || item.mode === "restart" ? "from scratch" : "goes on where it stopped"}</span>}
          </li>
        ))}
      </ul>
      {!stop && card.canContinue && (
        <LaunchChoice checked={restartAll} onChange={setRestartAll} disabled={state !== "open" || readOnly}
                      text="Restart them all from scratch" />
      )}
      {!stop && card.needsScope && (
        <fieldset className="mt-2 space-y-1" disabled={state !== "open" || readOnly}>
          <legend className="font-medium">
            Other protocols depend on {ids(withChildren.map((item) => item.protocolId))}
          </legend>
          <label className="flex items-start gap-2">
            <input type="radio" name={`many-scope-${card.protocolId}`} className="mt-1" checked={scope === "single"}
                   onChange={() => setScope("single")} />
            <span><strong>Only these</strong>: the ones depending on them are reset and lose their outputs, without running again</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name={`many-scope-${card.protocolId}`} className="mt-1" checked={scope === "all"}
                   onChange={() => setScope("all")} />
            <span><strong>Each with its whole workflow</strong>: the ones depending on them run again after them</span>
          </label>
        </fieldset>
      )}
      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <CardButtons state={state} applyText={stop ? "Stop them" : "Relaunch them"}
                     disabled={!stop && card.needsScope && scope === null}
                     onApply={() => void apply()} onCancel={() => setState("cancelled")} />
      )}
    </div>
  );
}

/** A new project: empty, or with the import of the data said (saved, its form opens to review it). */
/** What an import takes: its kind, folder, files found, values and gain. */
const VALUE_SOURCES: Record<string, string> = { read: "read from the metadata", derived: "worked out from the metadata",
  said: "as you said" };

function SourceTag({ source }: { source?: string | null }) {
  if (!source || !VALUE_SOURCES[source]) return null;
  return <span className="ml-1.5 text-[13.5px] text-gray-500 dark:text-gray-400">({VALUE_SOURCES[source]})</span>;
}

/** What the microscope wrote beside the first file, or that there was nothing to read. */
function MetadataNote({ card }: { card: HelpNewProjectCard | HelpAddImportCard }) {
  const metadata = card.metadata;
  if (!metadata) return null;
  const label = "text-gray-600 dark:text-gray-400";
  if (!metadata.found) {
    return (
      <div className={`mt-1.5 ${label}`} data-testid="import-metadata">
        {metadata.error
          ? `The metadata ${metadata.file ?? ""} could not be read (${metadata.error}): `
          : "No microscope metadata (EPU XML or SerialEM MDOC) beside the files: "}
        the values come only from what you said{card.missing.length ? "" : " or the template"}.
      </div>
    );
  }
  return (
    <div className={`mt-1.5 ${label}`} data-testid="import-metadata">
      Read from <span className="break-all font-mono text-[13.5px]">{metadata.file}</span>
      {metadata.format ? ` (${metadata.format}${metadata.detector ? `, ${metadata.detector}` : metadata.camera
        ? `, ${metadata.camera}` : ""})` : ""}. Check the values before launching.
      {(metadata.warnings ?? []).length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-amber-800 dark:text-amber-200">
          {(metadata.warnings ?? []).map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
    </div>
  );
}

function ImportDetails({ card }: { card: HelpNewProjectCard | HelpAddImportCard }) {
  const label = "text-gray-600 dark:text-gray-400";
  return (
    <>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className={label}>Import</dt>
        <dd className="first-letter:uppercase">{card.importTitle}{card.streaming ? ", in streaming" : ""}</dd>
        {card.folder && (
          <><dt className={label}>Folder</dt><dd className="break-all font-mono text-[13.5px]">{card.folder}</dd></>
        )}
        {card.pattern && (
          <><dt className={label}>Files</dt>
            <dd><span className="font-mono text-[13.5px]">{card.pattern}</span>:{" "}
              <strong>{(card.count ?? 0).toLocaleString()}{card.capped ? "+" : ""}</strong> found</dd></>
        )}
        {card.values.map((value) => (
          <div key={value.name} className="contents">
            <dt className={label}>{value.label}</dt><dd>{value.value}<SourceTag source={value.source} /></dd>
          </div>
        ))}
        {card.gainFile && (
          <><dt className={label}>Gain</dt><dd className="break-all"><span className="font-mono text-[13.5px]">
            {card.gainFile}</span><SourceTag source={card.gainSource} /></dd></>
        )}
      </dl>
      <MetadataNote card={card} />
      {card.examples.length > 0 && (
        <div className={`mt-1.5 ${label}`}>
          e.g. <span className="break-all font-mono text-[13.5px]">{card.examples.join(", ")}</span>
        </div>
      )}
    </>
  );
}

/** An output marked as a final result of the project (a star on its protocol), or no longer. */
function ResultCard({ card }: { card: HelpResultCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const unmark = card.action === "unmarkresult";
  const label = "text-gray-600 dark:text-gray-400";
  const what = `${card.output} of #${card.protocolId}${card.label ? ` ${card.label}` : ""}`;
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">
        {unmark ? `${what} is no longer a final result` : `Mark ${what} as a final result`}
      </div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      {card.note && <div className="mt-1">“{card.note}”</div>}
      {!unmark && (
        <div className={`mt-1.5 ${label}`}>
          {card.already ? "It is marked already: its note is updated."
            : "A star shows on the protocol in the graph and in the project's overview."}
        </div>
      )}
      <CardEnd state={state} error={error} done={unmark ? "Unmarked." : "Marked as a final result."}
               applyText={unmark ? "Unmark it" : "Mark it"} onCancel={() => setState("cancelled")}
               onApply={() => void run(() => applyHelpAction({ action: card.action, projectId: card.projectId,
                                                               protocolId: card.protocolId, outputName: card.output,
                                                               fields: { note: card.note } }))} />
    </div>
  );
}

/** Outputs joined into one set: what goes in and how many items come out; added and launched. */
const SHARE_LEVELS: { value: HelpShareLevel; text: string }[] = [
  { value: "view", text: "Only look at it" }, { value: "work", text: "Work in it" }, { value: "manage", text: "Manage it" },
];

/** Sharing the project: who was found for each name (the user picks when one matches several) and the access. */
function ShareCard({ card }: { card: HelpShareCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const readOnly = useContext(CardsReadOnly);
  const [level, setLevel] = useState<HelpShareLevel>(card.level);
  // A name with one match is taken; with several, the user picks (none at first)
  const [picked, setPicked] = useState<Record<string, string>>(() => Object.fromEntries(
    card.found.filter((item) => item.matches.length === 1)
      .map((item) => [item.asked, `${item.matches[0].kind}:${item.matches[0].id}`])));
  const label = "text-gray-600 dark:text-gray-400";
  const chosen = Object.values(picked).filter(Boolean);
  const ids = (kind: string) => [...new Set(chosen.filter((key) => key.startsWith(`${kind}:`))
    .map((key) => Number(key.split(":")[1])))];
  const apply = () => void run(async () => {
    await applyHelpAction({ action: "share", projectId: card.projectId, protocolId: "",
                            fields: { level, userIds: ids("user"), groupIds: ids("group") } });
  });
  const who = (match: HelpShareMatch) => match.kind === "group" ? `${match.name} (group)`
    : `${match.name}${match.email ? ` · ${match.email}` : ""}${match.institution ? ` · ${match.institution}` : ""}`;
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Share {card.project || `project ${card.projectId}`}</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      <div className="mt-2 space-y-1.5">
        {card.found.map((item) => (
          <div key={item.asked}>
            {item.matches.length === 0 ? (
              <span className="text-red-700 dark:text-red-300">Nobody found for “{item.asked}”.</span>
            ) : item.matches.length === 1 ? (
              <span><span className={label}>“{item.asked}”: </span><strong>{who(item.matches[0])}</strong></span>
            ) : (
              <label className="block">
                <span className={label}>“{item.asked}” matches {item.matches.length}: choose one</span>
                <select value={picked[item.asked] ?? ""} disabled={state !== "open" || readOnly}
                        aria-label={`Who is ${item.asked}`}
                        onChange={(event) => setPicked((current) => ({ ...current, [item.asked]: event.target.value }))}
                        className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-[14.5px] dark:border-gray-700 dark:bg-gray-950">
                  <option value="">Nobody</option>
                  {item.matches.map((match) => (
                    <option key={`${match.kind}:${match.id}`} value={`${match.kind}:${match.id}`}>{who(match)}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Access">
        {SHARE_LEVELS.map((option) => (
          <button key={option.value} type="button" role="radio" aria-checked={level === option.value}
                  disabled={state !== "open" || readOnly} onClick={() => setLevel(option.value)}
                  className={`rounded-lg border px-2.5 py-1 text-[13.5px] ${level === option.value
                    ? "border-blue-500 bg-blue-50 font-semibold text-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
                    : "border-gray-300 dark:border-gray-700"}`}>
            {option.text}
          </button>
        ))}
      </div>
      <CardEnd state={state} error={error} done={`Shared with ${chosen.length} (${SHARE_LEVELS.find(
                 (option) => option.value === level)?.text.toLowerCase()}); they get a notice.`}
               applyText="Share" onApply={apply} onCancel={() => setState("cancelled")}
               disabled={chosen.length === 0} />
    </div>
  );
}

/** Installing plugins of the catalog: the plugins found for each name said, to tick the ones to install. */
function PluginInstallCard({ card }: { card: HelpPluginInstallCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const readOnly = useContext(CardsReadOnly);
  const navigate = useNavigate();
  // A name with only one plugin to install is ticked; with several, the user ticks
  const [picked, setPicked] = useState<string[]>(() => [...new Set(card.found.flatMap((item) => {
    const missing = item.matches.filter((match) => !match.installed);
    return missing.length === 1 ? [missing[0].pipName] : [];
  }))]);
  const label = "text-gray-600 dark:text-gray-400";
  const toggle = (pipName: string) => setPicked((current) => current.includes(pipName)
    ? current.filter((name) => name !== pipName) : [...current, pipName]);
  const processing = useOptionalProcessingPlugins();
  const askAgain = useContext(AskAgain);
  // Installed for a protocol: once every installation ends well, the assistant is asked to propose it
  const [after, setAfter] = useState<"" | "waiting" | "failed">("");
  const apply = () => void run(async () => {
    const result = await applyHelpAction({ action: "installplugin", projectId: 0, protocolId: "",
                                           fields: { pipNames: picked } });
    // The Plugins page's tasks follow them, as when installed from there
    const tasks = (result.installing ?? []).flatMap((task) => task.taskId ? [{ ...task, taskId: task.taskId }] : []);
    for (const task of tasks) {
      processing?.registerTask({ taskId: task.taskId, pipName: task.pipName, operation: "install" });
    }
    const then = card.then;
    if (then && askAgain && processing && tasks.length > 0) {
      setAfter("waiting");
      void Promise.all(tasks.map((task) => processing.waitForTask(task.taskId)))
        .then((ends) => {
          if (!ends.every((end) => String(end.status).toUpperCase() === "SUCCESS")) {
            setAfter("failed");
            return;
          }
          setAfter("");
          askAgain(`The plugin is installed now: propose ${then.label} (${then.className})`
                   + `${then.protocolId ? ` after protocol ${then.protocolId}` : ""} in project ${then.projectId}.`);
        })
        .catch(() => setAfter("failed"));
    }
  });
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Install plugins</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      <div className="mt-2 space-y-2">
        {card.found.map((item) => (
          <div key={item.asked}>
            <div className={label}>“{item.asked}”</div>
            {item.matches.length === 0 ? (
              <div className="text-red-700 dark:text-red-300">No plugin found.</div>
            ) : item.matches.map((match) => (
              <label key={match.pipName} className="mt-1 flex items-start gap-2">
                <input type="checkbox" className="mt-1" aria-label={`Install ${match.name}`}
                       checked={match.installed || picked.includes(match.pipName)}
                       disabled={match.installed || state !== "open" || readOnly}
                       onChange={() => toggle(match.pipName)} />
                <span>
                  <strong>{match.name}</strong>
                  {match.version && <span className={label}> · {match.version}</span>}
                  {match.installed && <span className="text-green-700 dark:text-green-300"> · already installed</span>}
                  {match.summary && <span className={`block ${label}`}>{match.summary}</span>}
                </span>
              </label>
            ))}
          </div>
        ))}
      </div>
      <CardEnd state={state} error={error}
               done={`Installing ${picked.length === 1 ? "1 plugin" : `${picked.length} plugins`}: the Plugins page shows how it goes.`}
               applyText="Install" onApply={apply} onCancel={() => setState("cancelled")}
               disabled={picked.length === 0} />
      {after === "waiting" && card.then && (
        <div className={`mt-2 ${label}`}>When it is installed, the assistant goes on with {card.then.label}.</div>
      )}
      {after === "failed" && (
        <div className="mt-2 text-red-700 dark:text-red-300">The installation did not end well: the Plugins page shows why.</div>
      )}
      {state === "done" && !readOnly && (
        <button type="button" onClick={() => navigate("/plugins")}
                className="mt-2 rounded-lg border border-gray-300 px-2.5 py-1 text-[13.5px] dark:border-gray-700">
          Open the Plugins page
        </button>
      )}
    </div>
  );
}

/** Uninstalling a plugin: what uses it, confirmed by writing its name; not while its protocols run or other
 * plugins need it. */
function PluginUninstallCard({ card }: { card: HelpPluginUninstallCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const readOnly = useContext(CardsReadOnly);
  const [typed, setTyped] = useState("");
  const label = "text-gray-600 dark:text-gray-400";
  const blocked = card.running > 0
    ? `${card.running === 1 ? "1 of its protocols is" : `${card.running} of its protocols are`} running or waiting to run: wait until they end.`
    : card.dependents.length > 0 ? `These installed plugins need it: ${card.dependents.join(", ")}. Uninstall them first.` : "";
  const confirmed = typed.trim().toLowerCase() === card.name.toLowerCase()
    || typed.trim().toLowerCase() === card.pipName.toLowerCase();
  const processing = useOptionalProcessingPlugins();
  const apply = () => void run(async () => {
    const result = await applyHelpAction({ action: "uninstallplugin", projectId: 0, protocolId: "",
                                           fields: { pipName: card.pipName, confirm: typed.trim() } });
    if (result.taskId) processing?.registerTask({ taskId: result.taskId, pipName: card.pipName, operation: "uninstall" });
  });
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Uninstall {card.name}{card.version ? ` ${card.version}` : ""}</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      <div className="mt-2">
        {card.protocols > 0
          ? <>{card.protocols === 1 ? "1 protocol" : `${card.protocols} protocols`} in {card.projects === 1 ? "1 project" : `${card.projects} projects`} use it: they stay, but cannot be relaunched or opened fully without it.</>
          : "No protocol in the projects uses it."}
      </div>
      {blocked ? (
        <div className="mt-2 text-red-700 dark:text-red-300">{blocked}</div>
      ) : state === "open" && !readOnly && (
        <label className="mt-2 block">
          <span className={label}>Write <strong>{card.name}</strong> to confirm</span>
          <input value={typed} onChange={(event) => setTyped(event.target.value)} aria-label="Plugin name to confirm"
                 className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-[14.5px] dark:border-gray-700 dark:bg-gray-950" />
        </label>
      )}
      <CardEnd state={state} error={error} done="Uninstalling: the Plugins page shows how it goes."
               applyText="Uninstall" onApply={apply} onCancel={() => setState("cancelled")}
               disabled={!!blocked || !confirmed} />
    </div>
  );
}

function UnionCard({ card }: { card: HelpUnionCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const [added, setAdded] = useState("");
  const label = "text-gray-600 dark:text-gray-400";
  const apply = () => void run(async () => {
    const result = await applyHelpAction({
      action: "union", projectId: card.projectId, protocolId: "", name: card.title,
      fields: { inputs: card.inputs.map((item) => ({ protocolId: item.protocolId, output: item.output })),
                removeDuplicates: card.removeDuplicates } });
    setAdded(result.newProtocolId ?? "");
    if (result.newProtocolId) {
      requestFromHelpChat({ kind: "focusProtocol", projectId: card.projectId, protocolId: result.newProtocolId });
    }
  });
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Join into “{card.title}”</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
        {card.inputs.map((item) => (
          <li key={`${item.protocolId}.${item.output}`}>
            #{item.protocolId} {item.protocolLabel} · {item.output}
            {item.size != null && <span className={label}> · {item.size.toLocaleString()}</span>}
          </li>
        ))}
      </ol>
      <div className={`mt-1.5 ${label}`}>
        {card.removeDuplicates
          ? `Up to ${card.total.toLocaleString()} items: one in several of them goes once.`
          : `${card.total.toLocaleString()} items, all of them kept.`}
      </div>
      <CardEnd state={state} error={error} done={added ? `Added as #${added} and launched.` : "Added."}
               applyText="Join and launch" onApply={apply} onCancel={() => setState("cancelled")} />
    </div>
  );
}

/** More data imported into the project: added and launched at once when it can run, else its form opens. */
function AddImportCard({ card }: { card: HelpAddImportCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const [done, setDone] = useState("");
  const label = "text-gray-600 dark:text-gray-400";
  const apply = () => void run(async () => {
    const result = await applyHelpAction({
      action: "addimport", projectId: card.projectId, protocolId: "",
      fields: { data: card.importClass, folder: card.folder ?? "", pattern: card.pattern ?? "",
                streaming: card.streaming, gainFile: card.gainFile ?? "",
                ...Object.fromEntries(card.values.map((value) => [value.name, value.value])) } });
    const added = result.newProtocolId ?? "";
    if (added && result.started) {
      setDone(`Added as #${added} and launched.`);
      requestFromHelpChat({ kind: "focusProtocol", projectId: card.projectId, protocolId: added });
    } else if (added) {
      setDone(`Added as #${added}: its form is open.`);
      requestFromHelpChat({ kind: "openProtocol", projectId: card.projectId, protocolId: added });
    }
  });
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Import into {card.label}</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      <ImportDetails card={card} />
      <div className={`mt-2 ${label}`}>
        {card.launchable ? "It is added to the project and launched."
          : `It is added to the project without launching it: its form opens for you to ${card.missing.length
            ? `fill in ${card.missing.join(", ")}` : card.folder ? "review" : "choose the files"}, then launch it.`}
      </div>
      <CardEnd state={state} error={error} done={done || "Added."}
               applyText={card.launchable ? "Add and launch" : "Add it"}
               onApply={apply} onCancel={() => setState("cancelled")} />
    </div>
  );
}

/** A new project with a workflow template: its import with the folder and values said, the rest as the template
 * has it, launched up to the ticked stops. */
function NewProjectWorkflowCard({ card, workflow }: { card: HelpNewProjectCard;
  workflow: NonNullable<HelpNewProjectCard["workflow"]> }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const [stops, setStops] = useState<Set<string>>(
    () => new Set(workflow.steps.filter((step) => step.stop).map((step) => step.id)));
  const [made, setMade] = useState<{ projectId: number; text: string } | null>(null);
  const toggle = (id: string) => setStops((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const apply = () => void run(async () => {
    const result = await applyHelpAction({
      action: "newproject", projectId: 0, protocolId: "", name: card.name,
      stops: workflow.steps.filter((step) => stops.has(step.id)).map((step) => step.id),
      fields: { templateId: workflow.templateId, data: card.importClass ?? "", folder: card.folder ?? "",
                pattern: card.pattern ?? "", gainFile: card.gainFile ?? "",
                ...(workflow.streaming == null ? {} : { streaming: workflow.streaming }),
                ...Object.fromEntries(card.values.map((value) => [value.name, value.value])) } });
    if (result.projectId == null) return;
    const where = `/project/load/${encodeURIComponent(String(result.projectId))}`;
    if (result.errors?.length) {
      // Left on the card: what could not be launched is read before going to the project
      setMade({ projectId: result.projectId, text: chainResult(result) });
    } else {
      window.location.assign(where);
    }
  });
  const label = "text-gray-600 dark:text-gray-400";
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">New project “{card.name}” with {workflow.templateName}</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      {card.importClass && <ImportDetails card={card} />}
      {workflow.kept.length > 0 && (
        <div className="mt-2">
          <div className="font-medium">As the template has it</div>
          <dl className="mt-0.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            {workflow.kept.map((item) => (
              <div key={item.name} className="contents">
                <dt className={label}>{item.label}</dt><dd className="break-all">{item.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div className="mt-2">
        <div className="font-medium">
          {workflow.steps.length} protocols. It stops after the ticked ones for you to look:
        </div>
        <ul className="mt-1 max-h-60 space-y-0.5 overflow-y-auto rounded-lg border border-amber-200 bg-white/70 p-1.5 dark:border-amber-900 dark:bg-gray-950/40">
          {workflow.steps.map((step) => (
            <li key={step.id}>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={stops.has(step.id)} disabled={state !== "open"}
                       onChange={() => toggle(step.id)} aria-label={`Stop after ${step.label || step.className}`} />
                <span className="min-w-0">
                  {step.label || shortClass(step.className)}
                  {step.keyStep && <span className="ml-1.5 text-[13.5px] text-amber-700 dark:text-amber-300">{step.keyStep}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <div className={`mt-1 ${label}`}>
          The project is made and launched up to the stops; ask me to go on when you have looked.
        </div>
      </div>
      {made ? (
        <div className="mt-2">
          <div className="text-amber-800 dark:text-amber-200">{made.text}</div>
          <a href={`/project/load/${encodeURIComponent(String(made.projectId))}`}
             className="mt-1.5 inline-block font-medium text-blue-700 hover:underline dark:text-blue-300">
            Open the project
          </a>
        </div>
      ) : (
        <>
          {card.missing.length > 0 && (
            <div className="mt-2 font-medium text-red-700 dark:text-red-300" role="alert">
              It cannot be launched without the {card.missing.map((item) => item.charAt(0).toLowerCase() + item.slice(1))
                .join(" and the ")}: neither you, the
              data's metadata nor the template give it. Tell me the value.
            </div>
          )}
          <CardEnd state={state} error={error} done="Made: opening it…" applyText="Make and launch"
                   onApply={apply} onCancel={() => setState("cancelled")} disabled={card.missing.length > 0} />
        </>
      )}
    </div>
  );
}

function NewProjectCard({ card }: { card: HelpNewProjectCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const apply = () => void run(async () => {
    const result = await applyHelpAction({
      action: "newproject", projectId: 0, protocolId: "", name: card.name,
      fields: { data: card.importClass ?? "", folder: card.folder ?? "", pattern: card.pattern ?? "",
                streaming: card.streaming, gainFile: card.gainFile ?? "",
                ...Object.fromEntries(card.values.map((value) => [value.name, value.value])) } });
    if (result.projectId != null) {
      window.location.assign(`/project/load/${encodeURIComponent(String(result.projectId))}${result.newProtocolId
        ? `?protocol=${encodeURIComponent(result.newProtocolId)}&form=1` : ""}`);
    }
  });
  const label = "text-gray-600 dark:text-gray-400";
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">New project “{card.name}”</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      {card.importClass ? (
        <>
          <ImportDetails card={card} />
          <div className={`mt-2 ${label}`}>
            The import is added without launching it: its form opens for you to review{card.missing.length
              ? ` and fill in ${card.missing.join(", ")}` : card.folder ? "" : " and choose the files"}, then
            launch it.
          </div>
        </>
      ) : (
        <div className={`mt-1.5 ${label}`}>An empty project: it opens once made.</div>
      )}
      <CardEnd state={state} error={error} done="Made: opening it…" applyText="Make the project"
               onApply={apply} onCancel={() => setState("cancelled")} />
    </div>
  );
}

const fmt = (value: number | null | undefined, digits = 1) => value == null ? null : value.toFixed(digits);

/** Watching a project that processes in streaming: notices in the bell when something gets worse or stops. */
function WatchCard({ card }: { card: HelpWatchCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const [until, setUntil] = useState("");
  const now = card.now;
  const figures = now ? [
    now.items != null ? `${now.items} ${now.unit ?? "movies"}` : null,
    fmt(now.resolution) && `CTF ${fmt(now.resolution)} Å`,
    fmt(now.totalDrift) && `drift ${fmt(now.totalDrift)} Å`,
    fmt(now.particles, 0) && `${fmt(now.particles, 0)} particles per micrograph`,
  ].filter(Boolean) : [];
  if (card.action === "unwatch") {
    return (
      <div className={CARD_BOX} data-testid="help-action">
        <div className={CARD_EYEBROW}>Needs your confirmation</div>
        <div className="mt-0.5 font-semibold">Stop watching {card.label}</div>
        {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
        <CardEnd state={state} error={error} done="I stopped watching it." applyText="Stop watching"
                 onCancel={() => setState("cancelled")}
                 onApply={() => void run(() => applyHelpAction({ action: "unwatch", projectId: card.projectId,
                                                                 protocolId: "" }))} />
      </div>
    );
  }
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Watch {card.label} for {card.hours} h</div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      {figures.length > 0 && <div className="mt-1.5">Now: {figures.join(" · ")}</div>}
      <div className="mt-1.5 font-medium">I tell you in the bell when there is:</div>
      <ul className="mt-0.5 list-disc space-y-0.5 pl-5">
        {(card.watched ?? []).map((item) => <li key={item}>{item}</li>)}
      </ul>
      <div className="mt-1.5 text-gray-600 dark:text-gray-400">
        I stop by myself when the session is over, or ask me to stop.
      </div>
      <CardEnd state={state} error={error} done={`Watching${until ? ` until ${new Date(until).toLocaleString()}` : ""}.`}
               applyText="Watch it" onCancel={() => setState("cancelled")}
               onApply={() => void run(async () => {
                 const result = await applyHelpAction({ action: "watch", projectId: card.projectId, protocolId: "",
                                                        hours: card.hours });
                 setUntil(result.until ?? "");
               })} />
    </div>
  );
}

/** Freeing the temporary folders protocols left: how much each holds; their results stay. */
function CleanCard({ card }: { card: HelpCleanCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const ids = card.protocols.map((item) => item.protocolId);
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Free {formatBytes(card.bytes)} of temporary files in {card.label}</div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
        {card.protocols.map((item) => (
          <li key={item.protocolId}>
            #{item.protocolId} {item.label} · {item.status} · {formatBytes(item.bytes)}
            {item.onScratch && <span className="text-gray-600 dark:text-gray-400"> · on the fast disk</span>}
          </li>
        ))}
      </ul>
      <div className="mt-1.5 text-gray-600 dark:text-gray-400">
        Their results stay. A protocol continued later may redo some of its steps.
      </div>
      <CardEnd state={state} error={error} done={`Freed ${formatBytes(card.bytes)}.`} applyText="Free them"
               onCancel={() => setState("cancelled")}
               onApply={() => void run(() => applyHelpAction({ action: "cleantmp", projectId: card.projectId,
                                                               protocolId: card.protocolId, protocolIds: ids }))} />
    </div>
  );
}

/** Told in the bell when protocols end (finished, failed or stopped), or no longer. */
function AlertCard({ card }: { card: HelpAlertCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const stop = card.action === "unalert";
  const ids = card.protocols.map((item) => item.protocolId);
  const names = card.protocols.map((item) => `#${item.protocolId}${item.label ? ` ${item.label}` : ""}`).join(", ");
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">
        {stop ? `No longer tell me when ${names} end${ids.length > 1 ? "" : "s"}`
          : `Tell me when ${names} end${ids.length > 1 ? "" : "s"}`}
      </div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      {!stop && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
          {card.protocols.map((item) => (
            <li key={item.protocolId}>
              #{item.protocolId} {item.label} · {item.status}
              {item.already && <span className="text-gray-600 dark:text-gray-400"> · you are already told</span>}
            </li>
          ))}
        </ul>
      )}
      {!stop && (
        <div className="mt-1.5 text-gray-600 dark:text-gray-400">
          A notice in the bell when each one finishes, fails or is stopped.
        </div>
      )}
      <CardEnd state={state} error={error} done={stop ? "You will not be told." : "I will tell you in the bell."}
               applyText={stop ? "Stop telling me" : "Tell me"} onCancel={() => setState("cancelled")}
               onApply={() => void run(() => applyHelpAction({ action: card.action, projectId: card.projectId,
                                                               protocolId: card.protocolId, protocolIds: ids }))} />
    </div>
  );
}

/** A custom operation: what it does, what it reads, its script to check; added as a protocol and launched. */
function CustomCard({ card }: { card: HelpCustomCard }) {
  const { state, setState, error, run } = useSimpleApply(card);
  const [showScript, setShowScript] = useState(false);
  const [added, setAdded] = useState("");
  const label = "text-gray-600 dark:text-gray-400";
  const apply = () => void run(async () => {
    const result = await applyHelpAction({
      action: "custom", projectId: card.projectId, protocolId: "", name: card.title,
      fields: { operation: card.operation, script: card.script,
                inputs: card.inputs.map(({ protocolId, output }) => ({ protocolId, output })),
                ...(card.samplingRate ? { samplingRate: card.samplingRate } : {}) } });
    if (result.newProtocolId) {
      setAdded(result.newProtocolId);
      requestFromHelpChat({ kind: "focusProtocol", projectId: card.projectId, protocolId: result.newProtocolId });
    }
  });
  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 font-semibold">Custom operation “{card.title}”</div>
      {card.reason && <div className={`mt-0.5 ${label}`}>{card.reason}</div>}
      <div className="mt-2">{card.operation}</div>
      {card.inputs.length === 0 && (
        <div className="mt-2 font-medium">No inputs: it is made from nothing</div>
      )}
      {card.samplingRate ? <div className="mt-1">Pixel size: <strong>{card.samplingRate} Å/px</strong></div> : null}
      {card.inputs.length > 0 && (
        <div className={`mt-2 font-medium`}>{card.inputs.length === 1 ? "Input" : "Inputs, in this order"}</div>
      )}
      <ol className={`mt-0.5 space-y-0.5 ${card.inputs.length > 1 ? "list-decimal pl-5" : ""}`}>
        {card.inputs.map((item) => (
          <li key={`${item.protocolId}.${item.output}`}>
            <strong>#{item.protocolId}</strong> {item.protocolLabel} · {item.output}
            <span className={label}> ({item.type}{item.size != null ? `, ${item.size.toLocaleString()} items` : ""})</span>
          </li>
        ))}
      </ol>
      <button type="button" className="mt-2 text-[14px] font-medium text-blue-700 hover:underline dark:text-blue-300"
              aria-expanded={showScript} onClick={() => setShowScript((shown) => !shown)}>
        {showScript ? "Hide the script" : `Show the script (${card.lines} lines)`}
      </button>
      {showScript && (
        <pre className="mt-1.5 max-h-80 overflow-auto rounded-lg border border-gray-200 bg-white p-2.5 font-mono text-[13.5px] leading-snug text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
             data-testid="help-custom-script">{card.script}</pre>
      )}
      <div className={`mt-2 ${label}`}>
        It becomes a new protocol of the project with this script kept in it, and is launched. It runs on the
        server, writing only in its own folder. Check its result before using it.
      </div>
      <CardEnd state={state} error={error} done={added ? `Added as #${added} and launched.` : "Added and launched."}
               applyText="Add and launch" onApply={apply} onCancel={() => setState("cancelled")} />
    </div>
  );
}

function isTagCard(card: HelpActionCard): card is HelpTagCard {
  return card.action === "tag" || card.action === "untag";
}

/** A tag added by its name to protocols, or taken off them. */
function TagCard({ card }: { card: HelpTagCard }) {
  const readOnly = useContext(CardsReadOnly);
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState("");
  const remove = card.action === "untag";
  const toTag = card.protocols.filter((protocol) => (remove ? protocol.already : !protocol.already));

  const apply = async () => {
    setState("applying");
    setError(null);
    try {
      const result = await applyHelpAction({ action: card.action, projectId: card.projectId, protocolId: card.protocolId,
                                             tag: card.tag, protocolIds: toTag.map((protocol) => protocol.protocolId) });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      const changed = (remove ? result.untagged : result.tagged) ?? [];
      const list = changed.map((id) => `#${id}`).join(", ");
      setDone(remove ? (changed.length === 0 ? "None of them had it." : `Tag taken off ${list}.`)
        : (changed.length === 0 ? "They already had it." : `Tag added to ${list}.`));
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The tag could not be added");
      setState("open");
    }
  };

  return (
    <div className={CARD_BOX} data-testid="help-action">
      <div className={CARD_EYEBROW}>Needs your confirmation</div>
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold">
        {remove ? "Take off the tag" : "Add the tag"}
        <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-300 bg-white px-2.5 py-0.5 text-[14px] dark:border-gray-700 dark:bg-gray-900">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: card.color || "#9ca3af" }} aria-hidden="true" />
          {card.tag}
        </span>
      </div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}
      {card.newTag && !remove && <div className="mt-2 text-gray-600 dark:text-gray-400">The project has no such tag yet: it is created.</div>}
      {remove && <div className="mt-2 text-gray-600 dark:text-gray-400">The tag stays in the project for other protocols.</div>}
      <ul className="mt-1.5 space-y-0.5">
        {card.protocols.map((protocol) => (
          <li key={protocol.protocolId}>
            <strong>#{protocol.protocolId}</strong> {protocol.label}
            {remove ? !protocol.already && <span className="text-gray-500 dark:text-gray-400"> · does not have it</span>
              : protocol.already && <span className="text-gray-500 dark:text-gray-400"> · already has it</span>}
          </li>
        ))}
      </ul>
      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}
      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{done}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <CardButtons state={state} applyText={remove ? "Take it off" : "Add the tag"} onApply={() => void apply()}
                     onCancel={() => setState("cancelled")} disabled={toTag.length === 0} />
      )}
    </div>
  );
}

function ActionCard({ card }: { card: SimpleActionCard }) {
  const readOnly = useContext(CardsReadOnly);
  const [mode, setMode] = useState<HelpRelaunchMode>(card.action === "relaunch" ? card.mode : "restart");
  const [scope, setScope] = useState<"single" | "all" | null>(null);
  const [state, setState] = useState<"open" | "applying" | "done" | "cancelled">("open");
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [copyId, setCopyId] = useState<string | null>(null);
  const [launch, setLaunch] = useState(card.action === "duplicate" && Boolean(card.launch));
  const [started, setStarted] = useState(false);
  const danger = card.action === "delete";
  const confirmed = !danger || confirm.trim().replace(/^#/, "") === card.protocolId;
  const where = `#${card.protocolId}${card.label ? ` ${card.label}` : ""}`;
  const children = card.action === "relaunch" ? card.children : [];
  const needsScope = children.length > 0;
  const activeChildren = children.filter((child) => child.active);

  const apply = async () => {
    if (card.action === "next" && card.prepare) {
      setState("applying");
      setError(null);
      try {
        const result = await applyHelpAction({
          action: "prepare", projectId: card.projectId, protocolId: card.protocolId,
          changes: Object.fromEntries((card.changes ?? []).map((change) => [change.name, change.to])),
          fields: { className: card.nextClassName,
                    inputs: (card.links ?? []).map(({ param, protocolId, output }) => ({ param, protocolId, output })) },
        });
        const newId = String(result.newProtocolId ?? "");
        setCopyId(newId || null);
        requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
        if (newId && !requestFromHelpChat({ kind: "openProtocol", projectId: card.projectId, protocolId: newId })) {
          // The project is not open: it opens on the new protocol with its form
          window.location.assign(`/project/load/${encodeURIComponent(String(card.projectId))}?protocol=${
            encodeURIComponent(newId)}&form=1`);
          return;
        }
        setState("done");
      } catch (e) {
        setError(e instanceof Error ? e.message : "The protocol could not be prepared");
        setState("open");
      }
      return;
    }
    if (card.action === "next") {
      const shown = requestFromHelpChat({ kind: "openProtocolClass", projectId: card.projectId, className: card.nextClassName });
      if (!shown) {
        // The project is not open: it opens with the new protocol's form
        window.location.assign(`/project/load/${encodeURIComponent(String(card.projectId))}?newProtocol=${
          encodeURIComponent(card.nextClassName)}`);
        return;
      }
      setState("done");
      return;
    }
    setState("applying");
    setError(null);
    try {
      const base = { projectId: card.projectId, protocolId: card.protocolId };
      const result = await applyHelpAction(card.action === "stop" ? { ...base, action: "stop" }
        : card.action === "delete" ? { ...base, action: "delete", confirm: confirm.trim() }
          : card.action === "duplicate"
            ? { ...base, action: "duplicate", launch,
                changes: Object.fromEntries(card.changes.map((change) => [change.name, change.to])) }
            : { ...base, action: "relaunch", mode, scope: scope ?? undefined,
                changes: Object.fromEntries(card.changes.map((change) => [change.name, change.to])),
                ...(card.queue ? { queue: { name: card.queue.name, values: card.queue.values.map(
                  ({ name, value }) => ({ name, value })) } } : {}) });
      requestFromHelpChat({ kind: "refresh", projectId: card.projectId });
      if (card.action === "duplicate" && result.newProtocolId) setCopyId(result.newProtocolId);
      setStarted(Boolean(result.started));
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The action could not be applied");
      setState("open");
    }
  };

  const openForm = () => {
    if (!requestFromHelpChat({ kind: "openProtocol", projectId: card.projectId, protocolId: card.protocolId })) {
      setError(`Open project ${card.projectId} to see its form.`);
    }
  };

  const title = card.action === "stop" ? `Stop ${where}`
    : card.action === "next" ? (card.protocolId ? `Add ${card.nextLabel} after ${where}` : `Add ${card.nextLabel}`)
      : card.action === "duplicate" ? `Copy ${where}`
        : card.action === "delete" ? `Delete ${where}`
          : `${MODE_TEXT[mode].title} ${where}`;
  const doneText = card.action === "stop" ? "Stopping it."
    : card.action === "next" ? (card.prepare
      ? `Protocol${copyId ? ` #${copyId}` : ""} is saved with these values, not launched: check its form and launch it.`
      : card.protocolId ? "Its form is open: choose the input and launch it."
        : "Its form is open: fill it in and launch it.")
      : card.action === "duplicate" ? `Copy${copyId ? ` #${copyId}` : ""} made${started ? " and launched" : ", not launched"}.`
        : card.action === "delete" ? "Deleted."
          : `${MODE_TEXT[mode].title} sent.`;
  const applyText = card.action === "next" ? (card.prepare ? "Prepare it" : "Open its form") : card.action === "delete" ? "Delete"
    : card.action === "duplicate" ? (launch ? "Copy and launch" : "Make the copy") : "Apply";

  return (
    <div className={`mt-2 rounded-xl border p-3 text-[14.5px] text-gray-900 dark:text-gray-100 ${danger
      ? "border-red-300 bg-red-50/70 dark:border-red-900 dark:bg-red-950/25"
      : "border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20"}`}
         data-testid="help-action">
      <div className={`text-[13.5px] font-semibold uppercase tracking-wide ${danger
        ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300"}`}>
        {danger ? "Cannot be undone" : "Needs your confirmation"}
      </div>
      <div className="mt-0.5 font-semibold">{title}</div>
      {card.reason && <div className="mt-0.5 text-gray-600 dark:text-gray-400">{card.reason}</div>}

      {card.action === "duplicate" && (
        <>
          <div className="mt-2 text-gray-600 dark:text-gray-400">
            A new protocol. The original and what depends on it stay as they are.
          </div>
          <LaunchChoice checked={launch} onChange={setLaunch} disabled={state !== "open" || readOnly}
                        text="Launch the copy when it is made" />
        </>
      )}

      {card.action === "delete" && (
        <div className="mt-2 space-y-1">
          <div>
            <strong>It is deleted with its folder and results.</strong> They cannot be recovered.
          </div>
          {card.outputs.length > 0 && (
            <ul className="list-disc pl-5">
              {card.outputs.map((output) => (
                <li key={output.name}>
                  {output.name}{output.size != null ? `: ${output.size.toLocaleString()} items` : ""}
                </li>
              ))}
            </ul>
          )}
          {card.children.length > 0 && (
            <div>
              Protocols that use it lose their input:{" "}
              {card.children.map((child) => `#${child.protocolId}`).join(", ")}.
            </div>
          )}
          <label className="mt-1.5 block">
            <span className="text-gray-700 dark:text-gray-300">Write <strong>{card.protocolId}</strong> to confirm</span>
            <input value={confirm} onChange={(event) => setConfirm(event.target.value)} disabled={state !== "open"}
                   aria-label={`Write ${card.protocolId} to confirm`} inputMode="numeric"
                   className="mt-1 block w-32 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-[14.5px] outline-none focus:border-red-500 dark:border-red-800 dark:bg-gray-950" />
          </label>
        </div>
      )}

      {card.action === "next" && card.prepare && (
        <div className="mt-2 text-gray-600 dark:text-gray-400">
          A new protocol, saved and not launched: its form opens for you to check it and launch it.
        </div>
      )}
      {card.action === "next" && (card.links ?? []).length > 0 && (
        <ul className="mt-2 space-y-0.5" data-testid="help-next-links">
          {(card.links ?? []).map((link) => (
            <li key={link.param}>
              {link.label}: <strong>#{link.protocolId} {link.output}</strong>
            </li>
          ))}
        </ul>
      )}
      {(card.action === "relaunch" || card.action === "duplicate" || card.action === "next")
        && (card.changes ?? []).length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {(card.changes ?? []).map((change) => (
            <li key={change.name}>
              {change.label}: <span className="text-gray-500 line-through dark:text-gray-400">{change.fromText ?? valueText(change.from)}</span>
              {" → "}<strong>{change.toText ?? valueText(change.to)}</strong>
            </li>
          ))}
        </ul>
      )}

      {card.action === "relaunch" && card.queue && (
        <div className="mt-2" data-testid="help-relaunch-queue">
          {card.queue.name ? (
            <>
              <span>In the queue <strong>{card.queue.name}</strong></span>
              {card.queue.values.length > 0 && (
                <span className="text-gray-600 dark:text-gray-400">
                  {": "}{card.queue.values.map((item) => `${item.label || item.name} ${item.value}`).join(" · ")}
                </span>
              )}
            </>
          ) : <span>Without a queue: on the server's own machines</span>}
        </div>
      )}

      {card.action === "relaunch" && card.modes.length > 1 && (
        <fieldset className="mt-2 space-y-1" disabled={state !== "open"}>
          <legend className="sr-only">How to relaunch it</legend>
          {card.modes.map((value) => (
            <label key={value} className="flex items-start gap-2">
              <input type="radio" name={`mode-${card.protocolId}`} className="mt-1" checked={mode === value}
                     onChange={() => setMode(value)} />
              <span><strong>{MODE_TEXT[value].title}</strong>: {MODE_TEXT[value].note}</span>
            </label>
          ))}
        </fieldset>
      )}
      {card.action === "relaunch" && card.modes.length === 1 && (
        <div className="mt-2 text-gray-600 dark:text-gray-400">{MODE_TEXT[mode].title}: {MODE_TEXT[mode].note}.</div>
      )}

      {needsScope && (
        <fieldset className="mt-2 space-y-1" disabled={state !== "open"}>
          <legend className="font-medium">
            {children.length === 1 ? "1 protocol depends on it" : `${children.length} protocols depend on it`}:{" "}
            <span className="font-normal">{children.map((child) => `#${child.protocolId}`).join(", ")}</span>
          </legend>
          <label className="flex items-start gap-2">
            <input type="radio" name={`scope-${card.protocolId}`} className="mt-1" checked={scope === "single"}
                   onChange={() => setScope("single")} />
            <span><strong>Only this one</strong>: they are reset and lose their outputs, without running again</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name={`scope-${card.protocolId}`} className="mt-1" checked={scope === "all"}
                   onChange={() => setScope("all")} />
            <span><strong>The whole workflow</strong>: they run again after it</span>
          </label>
          {activeChildren.length > 0 && (
            <div className="text-amber-800 dark:text-amber-300">
              Running now: {activeChildren.map((child) => `#${child.protocolId}`).join(", ")}.
            </div>
          )}
        </fieldset>
      )}

      {error && <div className="mt-2 text-red-700 dark:text-red-300">{error}</div>}

      {readOnly ? <EarlierNote /> : state === "done" ? (
        <div className="mt-2 font-medium text-green-700 dark:text-green-300">{doneText}</div>
      ) : state === "cancelled" ? (
        <div className="mt-2 text-gray-500 dark:text-gray-400">Cancelled: nothing was done.</div>
      ) : (
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={() => void apply()}
                  disabled={state === "applying" || (needsScope && scope === null) || !confirmed}
                  className={`rounded-full px-3.5 py-1.5 text-[14px] font-medium text-white disabled:opacity-50 ${danger
                    ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}>
            {state === "applying" ? "Applying…" : applyText}
          </button>
          {card.action === "relaunch" && (
            <button type="button" onClick={openForm} disabled={state === "applying"}
                    className="rounded-full border border-blue-300 px-3.5 py-1.5 text-[14px] font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
              Open in the form
            </button>
          )}
          <button type="button" onClick={() => setState("cancelled")} disabled={state === "applying"}
                  className="rounded-full px-3.5 py-1.5 text-[14px] font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800">
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** The templates the user may start from a protocol's output: one click asks the assistant for its card. */
/** The answers the assistant offered to its question: one click sends it as the user's answer (only under the latest
 * answer: an earlier one's would be out of place). */
function ChoiceButtons({ options, onAsk }: { options: string[]; onAsk: (question: string) => void }) {
  const latest = useContext(LatestAnswer);
  const readOnly = useContext(CardsReadOnly);
  if (!latest || readOnly) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-2" data-testid="help-choices">
      {options.map((option) => (
        <button key={option} type="button" onClick={() => onAsk(option)}
                className="rounded-full border border-blue-300 bg-white px-3 py-1.5 text-left text-[14px] font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:bg-gray-900 dark:text-blue-300 dark:hover:bg-blue-950/40">
          {option}
        </button>
      ))}
    </div>
  );
}

function TemplateOptions({ card, onAsk }: { card: HelpTemplateOptions; onAsk: (question: string) => void }) {
  return (
    <div className="mt-2 space-y-1.5">
      {card.items.map((item) => (
        <div key={item.id} className="rounded-lg border border-gray-200 px-2.5 py-2 dark:border-gray-700">
          <div className="flex items-start gap-2">
            <Workflow className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-gray-900 dark:text-gray-100">{item.name}</div>
              <div className="text-[13.5px] text-gray-500 dark:text-gray-400">
                Adds {item.adds === 1 ? "1 protocol" : `${item.adds} protocols`}
                {item.keySteps.length > 0 && ` · ${item.keySteps.join(", ")}`}
              </div>
            </div>
            <button type="button"
                    onClick={() => onAsk(`Apply the template "${item.name}" (${item.id}) from protocol #${card.fromProtocolId}${card.fromOutput ? ` (${card.fromOutput})` : ""}`)}
                    className="shrink-0 rounded-full border border-blue-300 px-3 py-1 text-[13.5px] font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
              Use this one
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}


/** The processing report, to download: the PDF (written on the server, with the methods) and the workflow file. */
function ReportCard({ card }: { card: HelpReportCard }) {
  const [saving, setSaving] = useState<"" | "pdf" | "workflow">("");
  const hasFinal = (card.final?.length ?? 0) > 0;
  // With final results marked, by default only what led to them
  const [scope, setScope] = useState<"final" | "all">(hasFinal ? "final" : "all");
  const final = hasFinal && scope === "final";
  const stem = fileStem(`${card.project}${final ? "_final" : card.protocolId ? `_up_to_${card.protocolId}` : ""}`);

  return (
    <div className="mt-2 rounded-xl border border-gray-200 bg-gray-50 p-3 text-[14.5px] dark:border-gray-700 dark:bg-gray-800/60"
         data-testid="help-report">
      <div className="flex items-center gap-1.5 font-semibold text-gray-900 dark:text-gray-100">
        <FileText className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        Processing report of {card.project}{card.protocolId ? ` up to #${card.protocolId}` : ""}
      </div>
      {hasFinal && (
        <div className="mt-1.5 flex flex-col gap-1" role="radiogroup" aria-label="What the report takes">
          <label className="flex items-center gap-2">
            <input type="radio" name={`report-scope-${card.projectId}`} checked={scope === "final"}
                   onChange={() => setScope("final")} />
            What led to the final result (#{card.final!.join(", #")}): {card.finalProtocols} protocols
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name={`report-scope-${card.projectId}`} checked={scope === "all"}
                   onChange={() => setScope("all")} />
            The whole project: {card.protocols} protocols
          </label>
        </div>
      )}
      <div className="mt-0.5 text-gray-600 dark:text-gray-400">
        {(() => { const count = final ? card.finalProtocols ?? 0 : card.protocols;
          return count === 1 ? "1 protocol" : `${count} protocols`; })()}: programs and versions, every
        parameter, outputs and runs, and a methods text. The workflow file runs them again with the same parameters.
      </div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button type="button" onClick={() => setSaving("pdf")} className={PRIMARY_BUTTON}>
          Save PDF
        </button>
        <button type="button" onClick={() => setSaving("workflow")}
                className="rounded-full border border-blue-300 px-3.5 py-1.5 text-[14px] font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
          Save workflow file
        </button>
      </div>
      {saving && (
        <SaveToServerDialog
          title={saving === "pdf" ? "Save the report" : "Save the workflow file"}
          defaultFilename={saving === "pdf" ? `${stem}_report.pdf` : `${stem}_workflow.json`}
          onClose={() => setSaving("")}
          save={(directoryPath, filename) => saveReport({
            projectId: card.projectId, format: saving as "pdf" | "workflow", directoryPath, filename,
            ...(card.protocolId ? { protocolId: card.protocolId } : {}), ...(final ? { final: true } : {}) })}
        />
      )}
    </div>
  );
}

/** What the assistant looked at to answer: hidden until asked. */
const STAGE_STATE: Record<HelpTutorialState, { label: string; icon: typeof Circle; className: string }> = {
  done: { label: "Done", icon: CheckCircle2, className: "text-green-600 dark:text-green-400" },
  running: { label: "Running", icon: Loader2, className: "animate-spin text-sky-600 dark:text-sky-400" },
  waiting: { label: "Waiting for you", icon: Hand, className: "text-amber-600 dark:text-amber-400" },
  failed: { label: "Failed", icon: XCircle, className: "text-red-600 dark:text-red-400" },
  prepared: { label: "Added, not launched", icon: CircleDashed, className: "text-blue-600 dark:text-blue-400" },
  skipped: { label: "Not needed", icon: CircleMinus, className: "text-gray-400 dark:text-gray-500" },
  pending: { label: "To do", icon: Circle, className: "text-gray-300 dark:text-gray-600" },
};

/** A protocol the assistant found: the graph centres on it when the answer comes (if that project is open), and
 * the button does it again, or opens the project there. */
/** A project the assistant opened: the page goes to it once (without reloading, the chat stays), and again with
 * the button. */
function OpenProjectCard({ card }: { card: HelpOpenProjectCard }) {
  const latest = useContext(LatestAnswer);
  const readOnly = useContext(CardsReadOnly);
  const navigate = useNavigate();
  const focus = useHelpFocus();
  const openedRef = useRef(false);
  const path = `/project/load/${encodeURIComponent(String(card.projectId))}`;
  useEffect(() => {
    if (openedRef.current || !latest || readOnly) return;
    openedRef.current = true;
    if (Number(focus?.projectId) !== Number(card.projectId)) navigate(path);
  }, [latest, readOnly, focus?.projectId, card.projectId, navigate, path]);
  return (
    <button type="button" onClick={() => navigate(path)}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-blue-300 px-3 py-1.5 text-[14px] font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
      <ExternalLink className="h-4 w-4" aria-hidden="true" />
      Open project {card.name || card.projectId}
    </button>
  );
}

/** An output the assistant opened: the web's viewer opens at once for the latest answer, and again with the button. */
function ViewOutputCard({ card }: { card: HelpViewOutputCard }) {
  const latest = useContext(LatestAnswer);
  const readOnly = useContext(CardsReadOnly);
  const [open, setOpen] = useState(false);
  const shownRef = useRef(false);
  useEffect(() => {
    if (shownRef.current || !latest || readOnly) return;
    shownRef.current = true;
    setOpen(true);
  }, [latest, readOnly]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-blue-300 px-3 py-1.5 text-[14px] font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
        <ExternalLink className="h-4 w-4" aria-hidden="true" />
        Open {card.outputName} of #{card.protocolId}
      </button>
      {open && (
        <Suspense fallback={null}>
          <AnalyzeOutputDialog
            open
            onClose={() => setOpen(false)}
            projectId={card.projectId}
            protocolId={Number(card.protocolId)}
            protocolLabel={card.label}
            outputName={card.outputName}
            outputRaw={{ outputName: card.outputName, pointerClass: card.className }}
          />
        </Suspense>
      )}
    </>
  );
}

function FocusCard({ card }: { card: HelpFocusCard }) {
  const latest = useContext(LatestAnswer);
  const readOnly = useContext(CardsReadOnly);
  const shownRef = useRef(false);
  useEffect(() => {
    if (shownRef.current || !latest || readOnly) return;
    shownRef.current = true;
    requestFromHelpChat({ kind: "focusProtocol", projectId: card.projectId, protocolId: card.protocolId });
  }, [latest, readOnly, card.projectId, card.protocolId]);
  const show = () => {
    if (!requestFromHelpChat({ kind: "focusProtocol", projectId: card.projectId, protocolId: card.protocolId })) {
      window.location.assign(`/project/load/${encodeURIComponent(String(card.projectId))}?protocol=${
        encodeURIComponent(card.protocolId)}`);
    }
  };
  return (
    <button type="button" onClick={show}
            className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-blue-300 px-3 py-1.5 text-[14px] font-medium text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40">
      <LocateFixed className="h-4 w-4" aria-hidden="true" />
      Show #{card.protocolId}{card.label ? ` ${card.label}` : ""} in the graph
    </button>
  );
}

/** Where the project is on the usual road of a processing, under each answer of the tutor. */
function TutorialCard({ card }: { card: HelpTutorialCard }) {
  const latest = useContext(LatestAnswer);
  const [open, setOpen] = useState(latest);
  // Folded once a newer answer shows the progress again
  useEffect(() => { if (!latest) setOpen(false); }, [latest]);
  const done =card.stages.filter((stage) => stage.state === "done" || stage.state === "skipped").length;
  const current = card.stages.find((stage) => stage.key === card.current);
  return (
    <div className="mt-3 rounded-xl border border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-950/40"
         data-testid="help-tutorial">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left">
        <GraduationCap className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-gray-900 dark:text-gray-100">
            {card.title} · {done} of {card.stages.length} steps
          </span>
          {current && !open && (
            <span className="block truncate text-[13.5px] text-gray-500 dark:text-gray-400">Now: {current.title}</span>
          )}
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
                     aria-hidden="true" />
      </button>
      {open && (
        <ol className="space-y-0.5 px-2 pb-2">
          {card.stages.map((stage) => {
            const state = STAGE_STATE[stage.state] ?? STAGE_STATE.pending;
            const Icon = state.icon;
            const isCurrent = stage.key === card.current;
            const last = stage.protocols[stage.protocols.length - 1];
            return (
              <li key={stage.key} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${isCurrent
                ? "bg-blue-50 ring-1 ring-blue-200 dark:bg-blue-950/40 dark:ring-blue-900" : ""}`}>
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${state.className}`} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className={`block text-[14px] ${stage.state === "pending" || stage.state === "skipped"
                    ? "text-gray-500 dark:text-gray-400" : "text-gray-900 dark:text-gray-100"} ${isCurrent ? "font-semibold" : ""}`}>
                    {stage.title}
                  </span>
                  <span className="block text-[13.5px] text-gray-500 dark:text-gray-400">
                    {state.label}{stage.items ? ` · ${stage.items.toLocaleString()} items` : ""}
                    {last && (
                      <>
                        {" · "}
                        <button type="button" title={last.label} className={LINK_BUTTON}
                                onClick={() => requestFromHelpChat({ kind: "openProtocol", projectId: card.projectId,
                                                                     protocolId: last.id })}>
                          #{last.id}
                        </button>
                      </>
                    )}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function Steps({ steps }: { steps: string[] }) {
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
              className="inline-flex items-center gap-1 text-[13.5px] text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200">
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        {steps.length === 1 ? "Looked at 1 thing" : `Looked at ${steps.length} things`}
      </button>
      {open && (
        <ul className="mt-1 space-y-0.5 pl-5 text-[13.5px] text-gray-500 dark:text-gray-400">
          {steps.map((step, index) => <li key={index} className="list-disc">{step}</li>)}
        </ul>
      )}
    </div>
  );
}

function Answer({ answer, onAsk, earlier = false }: { answer: HelpAnswer; onAsk: (question: string) => void;
                                                     earlier?: boolean }) {
  return (
    <CardsReadOnly.Provider value={earlier}>
      <AnswerBody answer={answer} onAsk={onAsk} />
    </CardsReadOnly.Provider>
  );
}

function AnswerBody({ answer, onAsk }: { answer: HelpAnswer; onAsk: (question: string) => void }) {
  if (answer.assistant) {
    const found = answer.cards.filter(isSearchCard);
    return (
      <HelpBubble>
        {renderChatMarkdown(answer.text)}
        {found.length > 0 && (
          <>
            <div className="mb-1.5 mt-3 text-[13.5px] font-medium text-gray-500 dark:text-gray-400">From the help</div>
            <div className="space-y-1.5">
              {found.map((card, index) => <RelatedResult key={index} card={card} />)}
            </div>
          </>
        )}
        {answer.cards.map((card, index) => card.kind === "tutorial"
          ? <TutorialCard key={`u${index}`} card={card} /> : null)}
        {answer.cards.map((card, index) => card.kind === "templates"
          ? <TemplateOptions key={`t${index}`} card={card} onAsk={onAsk} /> : null)}
        {answer.cards.map((card, index) => card.kind === "choices"
          ? <ChoiceButtons key={`o${index}`} options={card.options} onAsk={onAsk} /> : null)}
        {answer.cards.map((card, index) => card.kind === "report" ? <ReportCard key={`r${index}`} card={card} /> : null)}
        {answer.cards.map((card, index) => card.kind === "comparison"
          ? <ComparisonCard key={`c${index}`} card={card} /> : null)}
        {answer.cards.map((card, index) => card.kind === "focus" ? <FocusCard key={`f${index}`} card={card} /> : null)}
        {answer.cards.map((card, index) => card.kind === "viewOutput"
          ? <ViewOutputCard key={`v${index}`} card={card} /> : null)}
        {answer.cards.map((card, index) => card.kind === "openProject"
          ? <OpenProjectCard key={`p${index}`} card={card} /> : null)}
        {answer.cards.map((card, index) => card.kind !== "action" ? null
          : card.action === "template" ? <TemplateCard key={index} card={card} />
            : card.action === "continue" ? <ContinueCard key={index} card={card} />
            : card.action === "subset" ? <SubsetCard key={index} card={card} />
            : isSubworkflowCard(card) ? <SubworkflowCard key={index} card={card} />
            : isTagCard(card) ? <TagCard key={index} card={card} />
            : card.action === "rename" ? <RenameCard key={index} card={card as HelpRenameCard} />
            : card.action === "schedule" ? <ScheduleCard key={index} card={card as HelpScheduleCard} />
            : card.action === "stopmany" || card.action === "relaunchmany"
              ? <ManyCard key={index} card={card as HelpManyCard} />
            : card.action === "newproject" ? ((card as HelpNewProjectCard).workflow
              ? <NewProjectWorkflowCard key={index} card={card as HelpNewProjectCard}
                                        workflow={(card as HelpNewProjectCard).workflow!} />
              : <NewProjectCard key={index} card={card as HelpNewProjectCard} />)
            : card.action === "watch" || card.action === "unwatch"
              ? <WatchCard key={index} card={card as HelpWatchCard} />
            : card.action === "cleantmp" ? <CleanCard key={index} card={card as HelpCleanCard} />
            : card.action === "addimport" ? <AddImportCard key={index} card={card as HelpAddImportCard} />
            : card.action === "union" ? <UnionCard key={index} card={card as HelpUnionCard} />
            : card.action === "share" ? <ShareCard key={index} card={card as HelpShareCard} />
            : card.action === "installplugin"
              ? <PluginInstallCard key={index} card={card as HelpPluginInstallCard} />
            : card.action === "uninstallplugin"
              ? <PluginUninstallCard key={index} card={card as HelpPluginUninstallCard} />
            : card.action === "markresult" || card.action === "unmarkresult"
              ? <ResultCard key={index} card={card as HelpResultCard} />
            : card.action === "alert" || card.action === "unalert"
              ? <AlertCard key={index} card={card as HelpAlertCard} />
            : card.action === "custom" ? <CustomCard key={index} card={card as HelpCustomCard} />
              : <ActionCard key={index} card={card as SimpleActionCard} />)}
        <Steps steps={answer.steps ?? []} />
      </HelpBubble>
    );
  }
  const found = answer.cards.filter(isSearchCard);
  const [main, ...related] = found;
  return (
    <HelpBubble>
      <p>{answer.text}</p>
      {main && <MainResult card={main} />}
      {related.length > 0 && (
        <>
          <div className="mb-1.5 mt-3 text-[13.5px] font-medium text-gray-500 dark:text-gray-400">Also related</div>
          <div className="space-y-1.5">
            {related.map((card, index) => <RelatedResult key={index} card={card} />)}
          </div>
        </>
      )}
      {answer.cards.map((card, index) => card.kind === "failure" ? <Failure key={index} card={card} />
        : card.kind === "suggestions" ? <Suggestions key={index} card={card} />
          : card.kind === "protocols" ? <ProtocolList key={index} card={card} onAsk={onAsk} />
            : card.kind === "outputs" ? <Outputs key={index} card={card} /> : null)}
    </HelpBubble>
  );
}

function QuickReplies({ items, disabled, onAsk }: { items: string[]; disabled: boolean; onAsk: (q: string) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 pl-10">
      {items.map((item) => (
        <button key={item} type="button" disabled={disabled} onClick={() => onAsk(item)}
                className="rounded-full border border-blue-200 bg-white px-3 py-1 text-[13.5px] text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:border-blue-900 dark:bg-gray-900 dark:text-blue-300 dark:hover:bg-blue-950/40">
          {item}
        </button>
      ))}
    </div>
  );
}

/** A chat to ask about ScipionWeb, the project and its protocols, answered with the web's own help. */
export default function HelpChat() {
  const focus = useHelpFocus();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const nextId = useRef(1);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = messages.some((message) => message.from === "help" && message.waiting);
  // Whether the AI assistant answers this user: without it there is no chat (null until the server says)
  const [status, setStatus] = useState<HelpChatStatus | null>(null);
  const ai = status?.assistant === true;
  // The conversation kept on the server that the questions go on (null: the next question starts one)
  const [conversationId, setConversationId] = useState<number | null>(null);
  // "tutor": the assistant guides the user step by step (kept with the conversation)
  const [mode, setMode] = useState<HelpChatMode | null>(null);
  const [view, setView] = useState<"chat" | "history">("chat");
  const [history, setHistory] = useState<HelpConversationSummary[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const restored = useRef(false);

  const keep = useCallback((id: number | null) => {
    setConversationId(id);
    storeConversation(id);
  }, []);

  const openConversation = useCallback(async (id: number) => {
    const loaded = await getConversation(id);
    setMessages(loaded.messages.map((message): Message => message.role === "user"
      ? { id: nextId.current++, from: "user", text: message.text }
      : { id: nextId.current++, from: "help", answer: message.answer ?? { text: message.text, cards: [] },
          earlier: true }));
    setMode(loaded.mode || null);
    keep(loaded.id);
    setView("chat");
  }, [keep]);

  // The first time it opens, back to the conversation open before a reload
  useEffect(() => {
    if (!open || restored.current) return;
    restored.current = true;
    const id = storedConversation();
    if (id && messages.length === 0) openConversation(id).catch(() => keep(null));
  }, [open, messages.length, openConversation, keep]);

  const showHistory = useCallback(() => {
    setView("history");
    setHistoryError(null);
    listConversations().then((loaded) => setHistory(loaded.conversations))
      .catch((error: unknown) => setHistoryError(error instanceof Error ? error.message : "Could not list them"));
  }, []);

  const startAgain = useCallback(() => {
    setMessages([]);
    setMode(null);
    keep(null);
    setView("chat");
  }, [keep]);

  const removeConversation = useCallback(async (id: number) => {
    try {
      await deleteConversation(id);
      setHistory((list) => (list ?? []).filter((item) => item.id !== id));
      if (id === conversationId) {
        setMessages([]);
        setMode(null);
        keep(null);
      }
    } catch (error) {
      setHistoryError(error instanceof Error ? error.message : "Could not delete it");
    }
  }, [conversationId, keep]);

  // Asked when the page loads, when the chat opens, when the window comes back to the front and when an
  // administrator saves the assistant's settings: it may be turned on or off at any time
  useEffect(() => {
    let alive = true;
    const load = () => getHelpChatStatus().then((loaded) => { if (alive) setStatus(loaded); }).catch(() => undefined);
    load();
    window.addEventListener("focus", load);
    window.addEventListener(ASSISTANT_SETTINGS_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener("focus", load);
      window.removeEventListener(ASSISTANT_SETTINGS_CHANGED, load);
    };
  }, [open]);
  useEffect(() => { if (status && !status.assistant) setOpen(false); }, [status]);

  useEffect(() => {
    if (!open) return undefined;
    inputRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, open]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }, [draft]);

  const ask = useCallback((question: string, askedMode: HelpChatMode | null = mode) => {
    const text = question.trim();
    if (!text || busy) return;
    if (askedMode !== mode) setMode(askedMode);
    const askedId = nextId.current++;
    const answerId = nextId.current++;
    const history: HelpTurn[] = messages.flatMap((message): HelpTurn[] => message.from === "user"
      ? [{ role: "user", text: message.text }]
      : message.answer ? [{ role: "assistant", text: message.answer.text }] : []).slice(-HISTORY_TURNS);
    setMessages((list) => [...list, { id: askedId, from: "user", text }, { id: answerId, from: "help", waiting: true }]);
    setDraft("");
    const where = { projectId: focus.projectId, protocolId: focus.protocolId };
    (askedMode ? askHelp(text, where, history, conversationId, askedMode) : askHelp(text, where, history, conversationId))
      .then((answer) => {
        if (answer.mode) setMode(answer.mode);
        if (answer.left !== undefined) setStatus((current) => current && ({ ...current, left: answer.left }));
        if (answer.conversationId) keep(answer.conversationId);
        setMessages((list) => list.map((message) => message.id === answerId
          ? { id: answerId, from: "help", answer } : message));
      })
      .catch((error: unknown) => setMessages((list) => list.map((message) => message.id === answerId
        ? { id: answerId, from: "help", error: error instanceof Error ? error.message : "The help could not answer" }
        : message)));
  }, [busy, focus.projectId, focus.protocolId, messages, conversationId, keep, mode]);
  const askQuick = useCallback((question: string) => ask(question), [ask]);
  // For cards that ask later (after an installation): always the latest ask, with the latest messages
  const askRef = useRef(ask);
  askRef.current = ask;
  const askFromCard = useCallback((question: string) => askRef.current(question), []);

  const tutor = mode === "tutor";
  const shortcuts: string[] = [];
  if (tutor) shortcuts.push("What do I do now?", "Is the result fine?", "Explain it more simply");
  else {
    if (focus.protocolId) shortcuts.push("Why did it fail?", "What comes next?");
    if (focus.projectId) shortcuts.push("How is the project going?");
  }
  const lastAnswerId = [...messages].reverse().find((message) => message.from === "help")?.id;
  const lastIsAnswer = messages.length > 0 && messages[messages.length - 1].from === "help" && !busy;

  // Without the AI assistant the chat answers too little to offer it
  if (!ai) return null;

  return (
    <>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-label="Help chat" title="Ask the help"
              aria-expanded={open}
              className="relative flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white">
        <MessageCircleQuestionMark className="h-5 w-5" />
      </button>
      {open && (
        <aside role="dialog" aria-label="Help chat"
               className="fixed inset-0 z-[70] flex flex-col overflow-hidden bg-gray-50 shadow-2xl dark:bg-gray-950 sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(680px,calc(100vh-7rem))] sm:w-[420px] sm:rounded-2xl sm:border sm:border-gray-200 sm:dark:border-gray-800">
          {/* The header of the web's dialogs and forms (DialogFrame) */}
          <header className="flex items-center gap-3 bg-[#333d49] px-4 py-3.5 text-white">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/10">
              <img src={LOGO_WHITE} alt="" aria-hidden="true" className="h-6 w-6 object-contain" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[16px] font-semibold">
                Help assistant
                {ai && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[13.5px] font-medium"
                        title={status?.left !== undefined ? `${status.left} questions left today` : undefined}>
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> AI
                  </span>
                )}
                {tutor && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[13.5px] font-medium"
                        title="The assistant guides you step by step">
                    <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" /> Tutor
                  </span>
                )}
              </div>
              <div className="truncate text-[14px] text-gray-200">
                {focus.projectId
                  ? <>{focus.projectName || `Project ${focus.projectId}`}{focus.protocolId
                    ? ` · #${focus.protocolId}${focus.protocolLabel ? ` ${focus.protocolLabel}` : ""}` : ""}</>
                  : ai ? "Answers with AI" : "Answers from the web's own help"}
              </div>
            </div>
            <button type="button" aria-label="Earlier conversations" title="Earlier conversations"
                    aria-pressed={view === "history"} onClick={() => (view === "history" ? setView("chat") : showHistory())}
                    className={`rounded-full p-2 text-gray-200 hover:bg-white/10 ${view === "history" ? "bg-white/15" : ""}`}>
              <History className="h-[18px] w-[18px]" />
            </button>
            {messages.length > 0 && (
              <button type="button" aria-label="New conversation" title="New conversation" onClick={startAgain}
                      className="rounded-full p-2 text-gray-200 hover:bg-white/10">
                <RotateCcw className="h-[18px] w-[18px]" />
              </button>
            )}
            <button type="button" aria-label="Close the help" title="Close" onClick={() => setOpen(false)}
                    className="rounded-full p-2 text-gray-200 hover:bg-white/10">
              <X className="h-5 w-5" />
            </button>
          </header>

          {view === "history" ? (
            <div className="flex-1 overflow-y-auto px-3.5 py-4" data-testid="help-history">
              <div className="mb-2 text-[15px] font-semibold text-gray-900 dark:text-gray-100">Earlier conversations</div>
              {historyError && <div className="text-[14.5px] text-red-700 dark:text-red-300">{historyError}</div>}
              {history === null && !historyError && <div className="text-[14.5px] text-gray-500">Loading…</div>}
              {history?.length === 0 && (
                <div className="text-[14.5px] text-gray-500 dark:text-gray-400">No conversations yet.</div>
              )}
              <ul className="space-y-1.5">
                {history?.map((item) => (
                  <li key={item.id} className={`flex items-start gap-1 rounded-lg border bg-white dark:bg-gray-900 ${item.id === conversationId
                    ? "border-blue-400 dark:border-blue-700" : "border-gray-200 dark:border-gray-800"}`}>
                    <button type="button" onClick={() => void openConversation(item.id).catch((error: unknown) =>
                              setHistoryError(error instanceof Error ? error.message : "Could not open it"))}
                            className="min-w-0 flex-1 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60">
                      <span className="flex items-center gap-1.5 text-[14.5px] font-medium text-gray-900 dark:text-gray-100">
                        {item.mode === "tutor" && (
                          <GraduationCap className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" aria-label="Tutor" />
                        )}
                        <span className="truncate">{item.title || "Untitled"}</span>
                      </span>
                      <span className="block truncate text-[13.5px] text-gray-500 dark:text-gray-400">
                        {new Date(item.updatedAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                        {item.project ? ` · ${item.project}` : ""} · {Math.ceil(item.messages / 2)} question{item.messages > 2 ? "s" : ""}
                      </span>
                    </button>
                    <button type="button" aria-label={`Delete ${item.title || "the conversation"}`} title="Delete"
                            onClick={() => void removeConversation(item.id)}
                            className="m-1.5 rounded-full p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
          <div ref={listRef} className="flex-1 space-y-4 overflow-y-auto px-3.5 py-4">
            {ai ? (
              <HelpBubble>
                <p>Hi! I can look at your projects to answer: why a protocol failed, what it produced, which protocol
                  or parameter to use.</p>
                <p className="mt-1.5 text-gray-600 dark:text-gray-400">
                  I never change anything without your confirmation. Write in any language.
                  {status?.left !== undefined && ` ${status.left} question${status.left === 1 ? "" : "s"} left today.`}
                </p>
              </HelpBubble>
            ) : (
              <HelpBubble>
                <p>Hi! I can help you with steps, parameters, protocols that failed and what to run next.</p>
                <p className="mt-1.5 text-gray-600 dark:text-gray-400">Write your question in English or Spanish.</p>
              </HelpBubble>
            )}
            {messages.length === 0 && ai && (
              <div className="pl-10">
                <button type="button" disabled={busy} onClick={() => ask(TUTOR_START, "tutor")}
                        className="flex w-full items-center gap-3 rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 text-left hover:bg-blue-50 disabled:opacity-50 dark:border-blue-900 dark:bg-gray-900 dark:hover:bg-blue-950/40">
                  <GraduationCap className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span>
                    <span className="block text-[15px] font-semibold text-blue-700 dark:text-blue-300">Guide me step by step</span>
                    <span className="block text-[13.5px] text-gray-500 dark:text-gray-400">
                      New to processing? I follow your project and tell you what to do next, and why.
                    </span>
                  </span>
                </button>
              </div>
            )}
            {messages.length === 0 && (
              <QuickReplies items={[...shortcuts, ...EXAMPLES]} disabled={busy} onAsk={askQuick} />
            )}
            {messages.map((message) => {
              if (message.from === "user") {
                return (
                  <div key={message.id} className="flex justify-end">
                    <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-tr-md bg-blue-600 px-3.5 py-2 text-[15px] text-white shadow-sm">
                      {message.text}
                    </div>
                  </div>
                );
              }
              if (message.waiting) return <Typing key={message.id} label={ai ? "Thinking" : "Looking in the help"} />;
              if (message.error) return <HelpBubble key={message.id} tone="error">{message.error}</HelpBubble>;
              return message.answer ? (
                <LatestAnswer.Provider key={message.id} value={message.id === lastAnswerId}>
                  <AskAgain.Provider value={askFromCard}>
                    <Answer answer={message.answer} onAsk={askQuick} earlier={message.earlier} />
                  </AskAgain.Provider>
                </LatestAnswer.Provider>
              ) : null;
            })}
            {lastIsAnswer && <QuickReplies items={shortcuts} disabled={busy} onAsk={askQuick} />}
          </div>
          )}

          <footer className="border-t border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900">
            <form className="flex items-end gap-2 rounded-3xl border border-gray-300 bg-white py-1.5 pl-4 pr-1.5 focus-within:border-blue-500 dark:border-gray-700 dark:bg-gray-950"
                  onSubmit={(event) => { event.preventDefault(); ask(draft); }}>
              <textarea ref={inputRef} rows={1} value={draft} maxLength={ai ? 2000 : 500} placeholder="Write your question…"
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); ask(draft); }
                        }}
                        className="max-h-[120px] flex-1 resize-none self-center bg-transparent py-1.5 text-[15.5px] text-gray-900 outline-none dark:text-gray-100" />
              <button type="submit" aria-label="Send" disabled={busy || !draft.trim()}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40">
                <SendHorizontal className="h-[18px] w-[18px]" />
              </button>
            </form>
          </footer>
        </aside>
      )}
    </>
  );
}
