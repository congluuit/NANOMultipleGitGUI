/** Palette commands of the projects: switch, create, edit the one shown. */
import { FolderPlus, Layers, Pencil } from "lucide-react";
import {
  registerCommands,
  type PaletteCommand,
  type PaletteContext,
} from "@/features/command-palette/registry";
import { switchView } from "./actions";
import { VIEW_ALL } from "./model";
import { useProjects } from "./store";

export function projectCommands(c: PaletteContext): PaletteCommand[] {
  const { t } = c;
  const { loaded, projects, view, openDialog } = useProjects.getState();
  if (!loaded) return [];
  const group = t("cmd.group.tabs");
  const current = projects.find((p) => p.id === view);
  const commands: PaletteCommand[] = [
    {
      id: "projects.new",
      title: t("projects.new"),
      group,
      icon: FolderPlus,
      keywords: ["new project", "group tabs", "du an moi", "nhom tab"],
      run: () => openDialog({ id: null, repoIds: [] }),
    },
  ];
  if (projects.length > 0) {
    commands.unshift({
      id: "projects.switch",
      title: t("projects.switch"),
      group,
      icon: Layers,
      keywords: ["switch project", "chuyen project", "du an"],
      flatten: true,
      children: () =>
        [{ id: VIEW_ALL, name: t("projects.all") }, ...projects].map((p) => ({
          id: p.id,
          title: p.name,
          group: "",
          icon: Layers,
          checked: p.id === view,
          run: () => switchView(p.id),
        })),
    });
  }
  if (current) {
    commands.push({
      id: "projects.edit",
      title: t("projects.edit", { name: current.name }),
      group,
      icon: Pencil,
      keywords: ["edit project", "rename project", "sua project", "doi ten"],
      run: () => openDialog({ id: current.id, repoIds: current.repoIds }),
    });
  }
  return commands;
}

registerCommands("projects", projectCommands);
