import i18n from "i18next";
import { commands, errorMessage, type StatusEntry } from "@/ipc";
import { useUi } from "@/stores/ui";
import { useWorkspace } from "@/stores/workspace";
import { invalidateWorktree } from "./queries";

/** Entries that can be staged, and the nested repositories among `entries`. */
export function splitNested(entries: readonly StatusEntry[]) {
  const nested = entries.filter((e) => e.nestedRepo).map((e) => e.path);
  return { files: entries.filter((e) => !e.nestedRepo), nested };
}

function joinPath(root: string, rel: string) {
  const sep = root.includes("\\") ? "\\" : "/";
  return `${root.replace(/[\\/]+$/, "")}${sep}${rel.split("/").join(sep)}`;
}

/**
 * Explains that `paths` hold their own Git repository and were not staged, with one click to
 * open each as its own tab or to ignore it in the outer repository.
 */
export function showNestedNotice(repoId: number, paths: readonly string[]) {
  if (paths.length === 0) return;
  const first = paths[0]!;
  const root = useWorkspace.getState().tabs.find((t) => t.id === repoId)?.path;
  const actions = [];
  if (root) {
    actions.push({
      label: i18n.t("wip.nested.open"),
      run: () =>
        void useWorkspace
          .getState()
          .open(joinPath(root, first))
          .catch((e) =>
            useUi.getState().showNotice({ kind: "error", repoId, message: errorMessage(e) }),
          ),
    });
  }
  actions.push({
    label: i18n.t("wip.nested.ignore"),
    run: () =>
      void Promise.all(paths.map((p) => commands.worktreeIgnoreNested(repoId, p)))
        .then(() => invalidateWorktree(repoId))
        .catch((e) =>
          useUi.getState().showNotice({ kind: "error", repoId, message: errorMessage(e) }),
        ),
  });
  useUi.getState().showNotice({
    kind: "info",
    repoId,
    message:
      paths.length === 1
        ? i18n.t("wip.nested.messageOne", { path: first })
        : i18n.t("wip.nested.messageMany", { count: paths.length, path: first }),
    hint: i18n.t("wip.nested.hint"),
    actions,
    durationMs: 15_000,
  });
}
