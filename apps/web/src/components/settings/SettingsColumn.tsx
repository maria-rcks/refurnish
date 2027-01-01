import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages, part, plural } from "gt-react";
import {
  lazy,
  Suspense,
  useDeferredValue,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ArchiveIcon,
  BotIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  FileDiffIcon,
  FlaskConicalIcon,
  FolderTreeIcon,
  GitBranchIcon,
  GlobeIcon,
  InfoIcon,
  KeyboardIcon,
  KeyRoundIcon,
  MessageSquareTextIcon,
  MessagesSquareIcon,
  MicIcon,
  PaletteIcon,
  PanelsTopLeftIcon,
  PlugIcon,
  ScanIcon,
  SearchIcon,
  ServerIcon,
  Settings2Icon,
  ShieldCheckIcon,
  SmartphoneIcon,
  WrenchIcon,
  XIcon,
} from "~/classicIcons";

import { cn } from "../../lib/utils";
import { mcpFailuresByEnvironmentAtom } from "../../state/presentation";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsScopeSentence } from "./SettingsScopeSentence";
import {
  searchSettings,
  revealSettingsSearchTarget,
  settingsNavGroups,
  SETTINGS_NAV_LABELS,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
  type SettingsSearchItem,
} from "./settingsSearch";
import { SETTINGS_PAGE_SUMMARIES } from "./settingsPageSummaries";
import {
  useAvailableSettingsSearchItems,
  useHasMcpGatewayEnvironment,
  useHasSecretProvidersEnvironment,
} from "./useAvailableSettingsSearchItems";
import { useSettingsSectionPrefetch } from "./useSettingsSectionPrefetch";
import "./SettingsColumn.css";

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** Set on a page opened from the settings list, so Esc and Back return to the list. */
    settingsFromList?: boolean;
  }
}

const T3ConnectSidebarSignIn = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarSignIn,
  })),
);
const T3ConnectSidebarAvatar = lazy(() =>
  import("../clerk/T3ConnectSidebarSignIn").then((module) => ({
    default: module.T3ConnectSidebarAvatar,
  })),
);

// One muted glyph per page, so the list can be scanned by shape as well as by name.
const SETTINGS_PAGE_ICONS: Readonly<
  Record<SettingsPath, ComponentType<{ "aria-hidden"?: boolean }>>
> = {
  "/settings/general": Settings2Icon,
  "/settings/diagnostics": WrenchIcon,
  "/settings/voice": MicIcon,
  "/settings/appearance": PaletteIcon,
  "/settings/chat": MessageSquareTextIcon,
  "/settings/diffs": FileDiffIcon,
  "/settings/projects": PanelsTopLeftIcon,
  "/settings/keybindings": KeyboardIcon,
  "/settings/snap-shot": ScanIcon,
  "/settings/providers": BotIcon,
  "/settings/tools": PlugIcon,
  "/settings/threads": MessagesSquareIcon,
  "/settings/browser": GlobeIcon,
  "/settings/devices": SmartphoneIcon,
  "/settings/scheduled-tasks": CalendarClockIcon,
  "/settings/source-control": GitBranchIcon,
  "/settings/worktrees": FolderTreeIcon,
  "/settings/connections": ServerIcon,
  "/settings/access": ShieldCheckIcon,
  "/settings/secrets": KeyRoundIcon,
  "/settings/maintenance": WrenchIcon,
  "/settings/labs": FlaskConicalIcon,
  "/settings/about": InfoIcon,
  "/settings/archived": ArchiveIcon,
};

function SettingsPageIcon({ path }: { path: SettingsPath }) {
  const Icon = SETTINGS_PAGE_ICONS[path];
  return <Icon aria-hidden />;
}

/**
 * Pages made of plain rows. A search mounts the page itself and shows only the matching rows, so
 * every result is changed with the page's own control. Other pages (providers, environments,
 * keybindings and the like) hold content that is not a row; their results open the page.
 */
const ROW_PAGES: Partial<Record<SettingsPath, ComponentType>> = {
  "/settings/general": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.GeneralSettingsPanel })),
  ),
  "/settings/appearance": lazy(() =>
    import("./AppearanceSettingsPanel").then((module) => ({
      default: module.AppearanceSettingsPanel,
    })),
  ),
  "/settings/chat": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.ChatSettingsPanel })),
  ),
  "/settings/diffs": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.DiffsSettingsPanel })),
  ),
  "/settings/threads": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.ThreadsSettingsPanel })),
  ),
  "/settings/maintenance": lazy(() =>
    import("./SettingsPanels").then((module) => ({ default: module.MaintenanceSettingsPanel })),
  ),
  "/settings/voice": lazy(() =>
    import("./VoiceSettingsPanel").then((module) => ({ default: module.VoiceSettingsPanel })),
  ),
  "/settings/snap-shot": lazy(() =>
    import("./SnapShotSettings").then((module) => ({ default: module.SnapShotSettings })),
  ),
  "/settings/browser": lazy(() =>
    import("./IntegrationsSettings").then((module) => ({
      default: module.BrowserSettingsPanel,
    })),
  ),
  "/settings/labs": lazy(() =>
    import("./LabsSettingsPanel").then((module) => ({ default: module.LabsSettingsPanel })),
  ),
  "/settings/worktrees": lazy(() =>
    import("./WorktreesSettings").then((module) => ({ default: module.WorktreesSettingsPanel })),
  ),
  "/settings/source-control": lazy(() =>
    import("./SourceControlSettings").then((module) => ({
      default: module.SourceControlSettingsPanel,
    })),
  ),
};

// Settings pages are heavy to mount, so only a narrow search shows live rows, and only for the
// pages of its best matches. Every other result is a link to its page.
const LIVE_ROWS_MAX_RESULTS = 30;
const LIVE_ROWS_MAX_PAGES = 3;

function useOpenSettingsPage() {
  const navigate = useNavigate();
  return ({ to, hash }: { readonly to: SettingsPath; readonly hash?: string }) => {
    if (hash) revealSettingsSearchTarget(hash);
    void navigate({
      to,
      hash: hash ?? "",
      hashScrollIntoView: false,
      state: { settingsTargetHighlight: true, settingsFromList: true },
    });
  };
}

/** The settings list: a search field over the settings pages, or over what it finds. */
export function SettingsList({
  query,
  onQueryChange,
  searchInputRef,
  currentPage,
}: {
  currentPage?: string | undefined;
  query: string;
  onQueryChange: (query: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
}) {
  const gt = useGT();
  const resultsRef = useRef<HTMLDivElement>(null);
  const searching = query.trim().length > 0;
  // Typing stays responsive while the results and the pages behind them mount.
  const resultsQuery = useDeferredValue(query);
  const showingResults = resultsQuery.trim().length > 0;
  // The field's own text while an IME composes, so unfinished input is never searched.
  const [draft, setDraft] = useState<string | null>(null);

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      onQueryChange("");
      return;
    }
    // The results are controls, not options: move into them.
    if (event.key === "ArrowDown" || (event.key === "Enter" && searching)) {
      const first = resultsRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      if (!first) return;
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <>
      <SettingsSlot>
        <div data-settings-list-search="">
          <SearchIcon aria-hidden />
          {/* Native search inputs clear on Escape even during IME composition. */}
          <input
            ref={searchInputRef}
            type="text"
            value={draft ?? query}
            onChange={(event) => {
              if (draft === null) onQueryChange(event.currentTarget.value);
              else setDraft(event.currentTarget.value);
            }}
            onCompositionStart={(event) => setDraft(event.currentTarget.value)}
            onCompositionEnd={(event) => {
              setDraft(null);
              onQueryChange(event.currentTarget.value);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder={gt`Search`}
            aria-label={gt`Search settings`}
            aria-controls={showingResults ? "settings-search-results" : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          {searching ? (
            <Button
              type="button"
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Clear settings search`}
              onClick={() => {
                onQueryChange("");
                searchInputRef.current?.focus();
              }}
            >
              <XIcon />
            </Button>
          ) : (
            <Kbd>/</Kbd>
          )}
        </div>
      </SettingsSlot>
      <div
        className="topbar-scroll-fade scrollbar-gutter-both flex min-h-0 flex-1 flex-col overflow-y-auto"
        data-settings-list-scroll=""
      >
        <div className="mx-auto flex w-full max-w-2xl flex-col px-4 pt-2 pb-12">
          {showingResults ? (
            <SettingsSearchResults query={resultsQuery} resultsRef={resultsRef} />
          ) : (
            <SettingsHome currentPage={currentPage} />
          )}
        </div>
      </div>
    </>
  );
}

/**
 * The row under the header that every step shares: the search field on the list, a page's own
 * actions on a page. Same place and height on each, so a step's first row starts where the
 * list's did. It keeps the scroll areas' gutters, so it lines up with their column.
 */
export function SettingsSlot({ children }: { children?: ReactNode }) {
  return (
    <div data-settings-slot="" className="scrollbar-gutter-both shrink-0 overflow-hidden">
      <div className="mx-auto flex w-full max-w-2xl flex-col px-4 pt-2">
        <div data-settings-slot-row="">{children}</div>
      </div>
    </div>
  );
}

const FOLDED_SELECTOR = '[hidden], [data-slot="collapsible-panel"]:not([data-open])';

const FOCUSABLE_SELECTOR =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

/** Before typing: one row per page, in the order the old navigation had, each with its state. */
function SettingsHome({ currentPage }: { currentPage: string | undefined }) {
  const gt = useGT();
  const m = useMessages();
  const { scope } = useSettingsScope();
  const openPage = useOpenSettingsPage();
  const navigate = useNavigate();
  const mcpIssues = useAtomValue(mcpFailuresByEnvironmentAtom);
  const groups = settingsNavGroups(
    useHasSecretProvidersEnvironment(),
    useHasMcpGatewayEnvironment(),
  );

  return (
    <div data-settings-list="home" className="flex flex-col">
      {/* Beside an open page, the page itself shows the scope. */}
      {currentPage === undefined && scope.kind !== "all" ? (
        <div data-settings-list-scope="">
          <SettingsScopeSentence />
        </div>
      ) : null}
      {mcpIssues.map(({ environmentId, label, failures }) => {
        const count = new Set(
          failures.map(({ definedBy, projectId, name }) =>
            JSON.stringify([definedBy, projectId, name]),
          ),
        ).size;
        const message = gt`${plural(
          { count },
          {
            one: part`${{ count }} MCP server needs attention`,
            other: part`${{ count }} MCP servers need attention`,
          },
        )}`;
        return (
          <SettingsLinkRow
            key={environmentId}
            returnKey={`mcp:${environmentId}`}
            icon={<CircleAlertIcon data-settings-list-warning="" />}
            title={message}
            detail={mcpIssues.length > 1 ? label : undefined}
            onOpen={() =>
              void navigate({
                to: "/settings/tools",
                search: { machine: environmentId },
                state: { settingsFromList: true },
              })
            }
          />
        );
      })}
      <nav aria-label={gt`Settings pages`} className="flex flex-col">
        {groups.map((group) =>
          group.paths.length > 0 ? (
            <div key={group.heading} data-settings-list-group="">
              {group.paths.map((path) => (
                <SettingsLinkRow
                  key={path}
                  returnKey={path}
                  icon={<SettingsPageIcon path={path} />}
                  title={m(SETTINGS_NAV_LABELS[path])}
                  current={currentPage === path}
                  value={currentPage ? null : <SettingsPageSummary path={path} />}
                  onOpen={() => openPage({ to: path })}
                  prefetch={path}
                />
              ))}
            </div>
          ) : null,
        )}
      </nav>
      <div data-settings-list-account="">
        <Suspense fallback={null}>
          <T3ConnectSidebarSignIn />
        </Suspense>
        <Suspense fallback={null}>
          <T3ConnectSidebarAvatar />
        </Suspense>
      </div>
    </div>
  );
}

function SettingsPageSummary({ path }: { path: SettingsPath }) {
  const m = useMessages();
  const Summary = SETTINGS_PAGE_SUMMARIES[path];
  return typeof Summary === "string" ? <>{m(Summary)}</> : <Summary />;
}

/** A row that opens a page. */
function SettingsLinkRow({
  current,
  returnKey,
  icon,
  title,
  detail,
  value,
  onOpen,
  prefetch,
}: {
  /** Names the row, so focus comes back to it when its page goes back to the list. */
  current?: boolean;
  returnKey?: string;
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  onOpen: () => void;
  prefetch?: SettingsPath;
}) {
  const preloadSection = useSettingsSectionPrefetch();
  return (
    <button
      type="button"
      data-settings-list-link=""
      aria-current={current ? "page" : undefined}
      data-settings-return-key={returnKey}
      onClick={onOpen}
      onPointerEnter={prefetch ? () => preloadSection(prefetch) : undefined}
      onFocus={prefetch ? () => preloadSection(prefetch) : undefined}
    >
      {icon}
      <span data-settings-list-link-title="">
        <span>{title}</span>
        {detail ? <small>{detail}</small> : null}
      </span>
      {value ? <span data-settings-list-link-value="">{value}</span> : null}
      <ChevronRightIcon aria-hidden data-settings-list-link-chevron="" />
    </button>
  );
}

function SettingsSearchResults({
  query,
  resultsRef,
}: {
  query: string;
  resultsRef: RefObject<HTMLDivElement | null>;
}) {
  const gt = useGT();
  const m = useMessages();
  const results = searchSettings(query, useAvailableSettingsSearchItems(), m);
  const openPage = useOpenSettingsPage();
  const groups: { path: SettingsPath; items: SettingsSearchItem[] }[] = [];
  for (const item of results) {
    const group = groups.find((candidate) => candidate.path === item.to);
    if (group) group.items.push(item);
    else groups.push({ path: item.to, items: [item] });
  }
  const livePaths = new Set(
    results.length > LIVE_ROWS_MAX_RESULTS
      ? []
      : groups
          .map((group) => group.path)
          .filter((path) => ROW_PAGES[path] !== undefined)
          .slice(0, LIVE_ROWS_MAX_PAGES),
  );

  return (
    <div
      ref={resultsRef}
      id="settings-search-results"
      data-settings-list="results"
      role="region"
      aria-label={gt`Settings search results`}
      className="flex flex-col"
    >
      <p role="status" className={cn(results.length > 0 && "sr-only")} data-settings-list-more="">
        {results.length === 0
          ? gt`No settings found`
          : gt`${plural(
              { count: results.length },
              {
                one: part`${{ count: results.length }} setting`,
                other: part`${{ count: results.length }} settings`,
              },
            )}`}
      </p>
      {groups.map(({ path, items }) => {
        const label = m(SETTINGS_SECTION_LABELS[path]);
        return (
          <section key={path} aria-label={label}>
            <h2 data-settings-list-label="">
              <button
                type="button"
                aria-label={gt`Open ${{ label }}`}
                data-settings-return-key={`group:${path}`}
                onClick={() => openPage({ to: path })}
              >
                {label}
                <span data-settings-list-count="">{items.length}</span>
                <ChevronRightIcon aria-hidden />
              </button>
            </h2>
            <PageRows path={path} items={items} live={livePaths.has(path)} />
          </section>
        );
      })}
    </div>
  );
}

/**
 * The given settings of one page. When live, the page mounts here and everything but their rows is
 * hidden, so each keeps the page's own control. A setting whose row is not on the page right now
 * (another scope, a folded section, a page made of more than rows) is a link to its page.
 */
function PageRows({
  path,
  items,
  live,
}: {
  path: SettingsPath;
  items: ReadonlyArray<Pick<SettingsSearchItem, "id" | "targetId" | "title" | "to">>;
  live: boolean;
}) {
  const m = useMessages();
  const Page = live ? ROW_PAGES[path] : undefined;
  const rootRef = useRef<HTMLDivElement>(null);
  const openPage = useOpenSettingsPage();
  const itemsKey = items.map((item) => `${item.id}:${item.targetId ?? ""}`).join(",");

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks the matching rows as the page's rows mount and unmount
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const mount = live ? root.querySelector("[data-settings-list-page]") : null;
    const candidates = itemsKey.split(",").map((entry) => {
      const [id = "", targetId = ""] = entry.split(":");
      return { id, anchors: [id, targetId].filter(Boolean) };
    });
    const write = () => {
      // Until the page renders, its rows are not missing, only loading.
      const loaded = !mount || mount.querySelector("[data-settings-page-scroll]") !== null;
      const matches = new Set<Element>();
      const found = new Set<string>();
      for (const { id, anchors } of candidates) {
        for (const anchor of anchors) {
          const element = mount?.querySelector(`#${CSS.escape(anchor)}`);
          // A row in a folded section is on the page but not shown; its page opens it.
          if (!element || element.closest(FOLDED_SELECTOR) !== null) continue;
          matches.add(element);
          found.add(id);
          break;
        }
      }
      if (mount) markShownRows(mount, matches);
      for (const fallback of root.querySelectorAll<HTMLElement>("[data-settings-list-fallback]")) {
        fallback.hidden = !loaded || found.has(fallback.dataset.settingsListFallback ?? "");
      }
    };
    write();
    if (!mount) return;
    // Rows mount after their data loads and move when the scope changes. The marks `write` sets
    // are not in the filter, so it never triggers itself.
    const observer = new MutationObserver(write);
    observer.observe(mount, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["id", "hidden", "data-open"],
    });
    return () => observer.disconnect();
  }, [itemsKey, live]);

  return (
    <div ref={rootRef} data-settings-list-rows={path}>
      {Page ? (
        <div data-settings-list-page="">
          <Suspense fallback={null}>
            <Page />
          </Suspense>
        </div>
      ) : null}
      {items.map((item) => (
        <div key={item.id} data-settings-list-fallback={item.id}>
          <SettingsLinkRow
            returnKey={`result:${item.id}`}
            title={m(item.title)}
            onOpen={() => openPage({ to: item.to, hash: item.targetId ?? item.id })}
            prefetch={item.to}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Marks the matching rows of a mounted page and the elements around them; SettingsColumn.css hides
 * the rest. Explicit marks keep a DOM change from restyling every element of the page.
 */
function markShownRows(mount: Element, matches: ReadonlySet<Element>) {
  const around = new Set<Element>();
  for (const match of matches) {
    const ancestors: Element[] = [];
    let element = match.parentElement;
    // A match inside another match is already shown with it.
    while (element && !matches.has(element)) {
      ancestors.push(element);
      if (element === mount) {
        for (const ancestor of ancestors) around.add(ancestor);
        break;
      }
      element = element.parentElement;
    }
  }
  for (const [attribute, marked] of [
    ["data-settings-list-match", matches],
    ["data-settings-list-around", around],
  ] as const) {
    for (const element of [mount, ...mount.querySelectorAll(`[${attribute}]`)]) {
      if (!marked.has(element)) element.removeAttribute(attribute);
    }
    for (const element of marked) element.setAttribute(attribute, "");
  }
}
