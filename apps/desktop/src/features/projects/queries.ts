import { useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { commands, type Project } from "@/ipc";

/** Name and folder of every repository of a project, open or not. */
export function useProjectRepos(project: Project | null) {
  return useQuery({
    queryKey: ["projectRepos", project?.id ?? null, project?.repoIds ?? []],
    queryFn: () => commands.projectRepos(project!.id),
    enabled: isTauri() && project !== null,
    gcTime: 0,
  });
}
