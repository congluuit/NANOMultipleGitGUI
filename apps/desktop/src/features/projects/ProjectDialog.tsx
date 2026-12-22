import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage } from "@/ipc";
import { useWorkspace } from "@/stores/workspace";
import { saveProject } from "./actions";
import { MAX_PROJECT_NAME, nameProblem, projectsWith } from "./model";
import { useProjectRepos } from "./queries";
import { useProjects, type ProjectDialogRequest } from "./store";

/** From this many repositories on, the list gets a filter box. */
const FILTER_MIN = 8;

/** Mounted once in `App.tsx`. */
export function ProjectDialogHost() {
  const request = useProjects((s) => s.dialog);
  return request ? <ProjectDialog key={request.id ?? "new"} request={request} /> : null;
}

function ProjectDialog({ request }: { request: ProjectDialogRequest }) {
  const { t } = useTranslation();
  const close = useProjects((s) => s.closeDialog);
  const projects = useProjects((s) => s.projects);
  const tabs = useWorkspace((s) => s.tabs);
  const project = projects.find((p) => p.id === request.id) ?? null;
  const members = useProjectRepos(project);

  const [name, setName] = useState(project?.name ?? "");
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set(request.repoIds));
  const [filter, setFilter] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The open tabs, then the project's repositories whose tab is closed.
  const openIds = new Set(tabs.map((tab) => tab.id));
  const repos = [
    ...tabs.map((tab) => ({ id: tab.id, name: tab.name, path: tab.path })),
    ...(members.data ?? []).filter((r) => !openIds.has(r.id)),
  ];
  const needle = filter.trim().toLowerCase();
  const listed = repos.filter(
    (r) => r.name.toLowerCase().includes(needle) || r.path.toLowerCase().includes(needle),
  );
  const allTicked = listed.length > 0 && listed.every((r) => ticked.has(r.id));

  const problem = nameProblem(name, projects, project?.id);
  const nameError =
    problem === "taken" || (problem === "empty" && submitted)
      ? t(`projects.nameProblem.${problem}`)
      : null;

  const tick = (ids: number[], on: boolean) =>
    setTicked((now) => {
      const next = new Set(now);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const submit = async () => {
    setSubmitted(true);
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    try {
      await saveProject(project?.id ?? null, name, [...ticked]);
      close();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const others = (repoId: number) =>
    projectsWith(projects, repoId)
      .filter((p) => p.id !== project?.id)
      .map((p) => p.name)
      .join(", ");

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {project ? t("projects.editTitle", { name: project.name }) : t("projects.newTitle")}
          </DialogTitle>
          <DialogDescription>{t("projects.dialogHint")}</DialogDescription>
        </DialogHeader>
        <form
          id="project-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="project-name" className="text-xs font-semibold">
              {t("projects.name")}
            </label>
            <input
              id="project-name"
              autoFocus
              value={name}
              maxLength={MAX_PROJECT_NAME}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={nameError !== null}
              aria-describedby={nameError ? "project-name-error" : undefined}
              className="h-8 w-full rounded-md border bg-background px-2 text-sm focus:border-primary focus:outline-none aria-invalid:border-danger"
            />
            {nameError && (
              <p id="project-name-error" className="text-xs text-danger">
                {nameError}
              </p>
            )}
          </div>
          <fieldset className="min-w-0 space-y-1.5">
            <legend className="text-xs font-semibold">{t("projects.repos")}</legend>
            {repos.length >= FILTER_MIN && (
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                // Enter here narrows the list; it must not save a half-filled project.
                onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
                placeholder={t("projects.filter")}
                aria-label={t("projects.filter")}
                className="h-8 w-full rounded-md border bg-background px-2 text-xs focus:border-primary focus:outline-none"
              />
            )}
            {repos.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("projects.noRepos")}</p>
            ) : (
              <div className="max-h-64 overflow-y-auto rounded-md border">
                {listed.length > 1 && (
                  <label className="flex cursor-pointer items-center gap-2 border-b px-2 py-1.5 text-xs text-muted-foreground hover:bg-accent">
                    <input
                      type="checkbox"
                      className="accent-primary"
                      checked={allTicked}
                      onChange={() =>
                        tick(
                          listed.map((r) => r.id),
                          !allTicked,
                        )
                      }
                    />
                    {t("projects.tickAll", { count: listed.length })}
                  </label>
                )}
                {listed.map((r) => {
                  const also = others(r.id);
                  return (
                    <label
                      key={r.id}
                      title={r.path}
                      className="flex cursor-pointer items-center gap-2 px-2 py-1.5 text-xs hover:bg-accent"
                    >
                      <input
                        type="checkbox"
                        className="accent-primary"
                        checked={ticked.has(r.id)}
                        onChange={(e) => tick([r.id], e.target.checked)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{r.name}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {r.path}
                        </span>
                      </span>
                      {also && (
                        <span className="max-w-32 shrink-0 truncate text-[11px] text-muted-foreground">
                          {t("projects.alsoIn", { names: also })}
                        </span>
                      )}
                    </label>
                  );
                })}
                {listed.length === 0 && (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("tabs.noMatch")}</p>
                )}
              </div>
            )}
            {members.error && <p className="text-xs text-danger">{errorMessage(members.error)}</p>}
          </fieldset>
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
        </form>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="project-form" size="sm" disabled={busy}>
            {t(project ? "projects.save" : "projects.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
