import { ChevronDown, FolderOpen, FolderPlus, Layers, Pencil, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { hasPending, sumPending } from "@/features/pending/model";
import { PendingBadges } from "@/features/pending/PendingBadges";
import { usePendingMap } from "@/features/pending/queries";
import { useWorkspace } from "@/stores/workspace";
import { deleteProject, openClosedRepos, switchView } from "./actions";
import { tabsInView, VIEW_ALL, VIEW_NONE } from "./model";
import { useProjects } from "./store";

/**
 * Left of the tabs: which project's tabs are shown. The menu lists the projects with the work
 * waiting in each; a dot on the button says that a project not shown now has some.
 */
export function ProjectSwitcher() {
  const { t } = useTranslation();
  const tabs = useWorkspace((s) => s.tabs);
  const projects = useProjects((s) => s.projects);
  const view = useProjects((s) => s.view);
  const loaded = useProjects((s) => s.loaded);
  const openDialog = useProjects((s) => s.openDialog);
  const pending = usePendingMap(tabs);
  if (!loaded || (projects.length === 0 && tabs.length === 0)) return null;

  const current = projects.find((p) => p.id === view) ?? null;
  const row = (id: string, name: string) => {
    const shown = tabsInView(tabs, projects, id);
    return { id, name, open: shown.length, work: sumPending(shown.map((x) => pending.get(x.id))) };
  };
  const none = row(VIEW_NONE, t("projects.none"));
  const rows = [
    row(VIEW_ALL, t("projects.all")),
    ...projects.map((p) => row(p.id, p.name)),
    ...(projects.length > 0 && none.open > 0 ? [none] : []),
  ];
  const elsewhere =
    view === VIEW_ALL
      ? []
      : rows.filter((r) => r.id !== VIEW_ALL && r.id !== view && hasPending(r.work));
  const openIds = new Set(tabs.map((tab) => tab.id));
  const closed = current?.repoIds.filter((id) => !openIds.has(id)).length ?? 0;

  const name = rows.find((r) => r.id === view)?.name ?? t("projects.all");
  const label = projects.length === 0 ? t("projects.start") : t("projects.current", { name });
  const waiting =
    elsewhere.length > 0
      ? t("projects.elsewhere", { names: elsewhere.map((r) => r.name).join(", ") })
      : null;
  const title = waiting ? `${label}. ${waiting}` : label;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid="project-switcher"
        aria-label={title}
        title={title}
        className="relative flex h-7 max-w-44 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs font-medium hover:bg-surface data-[state=open]:bg-surface"
      >
        <Layers className="size-4 shrink-0 text-muted-foreground" />
        {projects.length > 0 && <span className="truncate">{name}</span>}
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        {waiting && (
          <span
            aria-hidden
            data-testid="project-elsewhere"
            className="absolute top-0.5 left-4 size-2 rounded-full bg-warning ring-2 ring-surface-2"
          />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        {projects.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("projects.intro")}</p>
        ) : (
          <DropdownMenuRadioGroup value={view} onValueChange={switchView}>
            {rows.map((r) => (
              <DropdownMenuRadioItem key={r.id} value={r.id} className="text-xs">
                <span className="min-w-0 flex-1 truncate" title={r.name}>
                  {r.name}
                </span>
                <PendingBadges pending={r.work} />
                <span
                  className="min-w-4 text-right text-muted-foreground tabular-nums"
                  title={t("projects.openTabs", { count: r.open })}
                >
                  {r.open}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
        <DropdownMenuSeparator />
        {current && (
          <>
            {closed > 0 && (
              <DropdownMenuItem className="text-xs" onSelect={() => void openClosedRepos(current)}>
                <FolderOpen />
                {t("projects.openClosed", { count: closed })}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              className="text-xs"
              onSelect={() => openDialog({ id: current.id, repoIds: current.repoIds })}
            >
              <Pencil />
              <span className="truncate">{t("projects.edit", { name: current.name })}</span>
            </DropdownMenuItem>
            <DropdownMenuItem className="text-xs" onSelect={() => void deleteProject(current)}>
              <Trash2 />
              <span className="truncate">{t("projects.delete", { name: current.name })}</span>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuItem
          className="text-xs"
          onSelect={() => openDialog({ id: null, repoIds: [] })}
        >
          <FolderPlus />
          {t("projects.new")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
