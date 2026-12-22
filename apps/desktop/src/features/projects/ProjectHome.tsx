import { Download, FolderGit2, FolderOpen, FolderPlus, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { openCloneDialog } from "@/features/clone/commands";
import {
  newRepositoryWithDialog,
  openRepository,
  openRepositoryWithDialog,
} from "@/features/repos/actions";
import { errorMessage, type Project } from "@/ipc";
import { openClosedRepos } from "./actions";
import { useProjectRepos } from "./queries";

/** Shown for a project without an open tab: its repositories to reopen, or how to add one. */
export function ProjectHome({ project }: { project: Project }) {
  const { t } = useTranslation();
  const repos = useProjectRepos(project);
  const list = repos.data ?? [];
  const available = list.filter((r) => r.exists).length;
  return (
    <main className="flex min-h-0 flex-1 justify-center overflow-y-auto bg-background p-8">
      <div className="flex w-full max-w-xl flex-col gap-4 pt-8">
        <div>
          <h1 className="text-xl font-bold break-words">{project.name}</h1>
          <p className="text-sm text-muted-foreground">
            {t(project.repoIds.length > 0 ? "projects.home.closed" : "projects.home.empty")}
          </p>
        </div>
        {repos.isLoading && (
          <p className="text-xs text-muted-foreground">{t("projects.home.loading")}</p>
        )}
        {repos.error && <p className="text-xs text-danger">{errorMessage(repos.error)}</p>}
        {list.length > 0 && (
          <ul className="divide-y rounded-md border bg-surface">
            {list.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  disabled={!r.exists}
                  onClick={() => void openRepository(r.path)}
                  title={r.path}
                  className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left hover:text-primary disabled:cursor-not-allowed disabled:text-muted-foreground"
                >
                  {r.exists ? (
                    <FolderGit2 className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <TriangleAlert className="size-4 shrink-0 text-warning" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{r.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {r.exists ? r.path : `${t("repos.missing")} · ${r.path}`}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          {available > 1 && (
            <Button onClick={() => void openClosedRepos(project)}>
              <FolderOpen />
              {t("projects.openClosed", { count: available })}
            </Button>
          )}
          <Button
            variant={available > 1 ? "outline" : "default"}
            onClick={() => void openRepositoryWithDialog(t("repos.pickOpen"))}
          >
            <FolderOpen />
            {t("repos.open")}
          </Button>
          <Button
            variant="outline"
            onClick={() => void newRepositoryWithDialog(t("repos.pickNew"))}
          >
            <FolderPlus />
            {t("repos.new")}
          </Button>
          <Button variant="outline" onClick={() => openCloneDialog()}>
            <Download />
            {t("clone.open")}
          </Button>
        </div>
      </div>
    </main>
  );
}
