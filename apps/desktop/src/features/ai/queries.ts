import { useQuery } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { type AiConfig, type AiSettingsView, commands } from "@/ipc";
import { queryClient } from "@/lib/queryClient";
import {
  accessOf,
  type AiChoice,
  CLI_OF,
  type FullAiConfig,
  hasCli,
  isLocalUrl,
  normalizeConfig,
  PROVIDERS,
  sameBaseUrl,
  sameChoice,
} from "./model";

export const aiKeys = {
  settings: ["ai", "settings"] as const,
  ollama: ["ai", "ollama"] as const,
  cli: ["ai", "cli"] as const,
  local: ["ai", "local"] as const,
};

export function useAiSettings() {
  return useQuery({
    queryKey: aiKeys.settings,
    queryFn: () => commands.aiSettings(),
    enabled: isTauri(),
    staleTime: Infinity,
  });
}

/** The config with defaults filled in (`null` until loaded). */
export function useAiConfig(): FullAiConfig | null {
  const data = useAiSettings().data;
  return data ? normalizeConfig(data.config) : null;
}

/** Stores the config; the cache is updated first so switches react at once. */
export async function saveAiConfig(config: AiConfig): Promise<AiSettingsView | undefined> {
  queryClient.setQueryData<AiSettingsView>(aiKeys.settings, (old) =>
    old ? { ...old, config } : old,
  );
  if (!isTauri()) return undefined;
  try {
    const view = await commands.aiSettingsSave(config);
    queryClient.setQueryData(aiKeys.settings, view);
    return view;
  } catch (e) {
    await queryClient.invalidateQueries({ queryKey: aiKeys.settings });
    throw e;
  }
}

export function setAiSettings(view: AiSettingsView) {
  queryClient.setQueryData(aiKeys.settings, view);
}

export function useOllamaStatus(enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.ollama,
    queryFn: () => commands.aiOllamaStatus(),
    enabled: enabled && isTauri(),
    staleTime: 0,
    retry: false,
  });
}

export const refreshOllama = () => queryClient.invalidateQueries({ queryKey: aiKeys.ollama });

/** Claude Code, Codex and Gemini CLI on this computer. */
export function useCliStatus(enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.cli,
    queryFn: () => commands.aiCliStatus(),
    enabled: enabled && isTauri(),
    staleTime: 60_000,
    // Back from the terminal sign-in: show the new state without a click.
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export const refreshCli = () => queryClient.invalidateQueries({ queryKey: aiKeys.cli });

/** Ollama and LM Studio with their OpenAI-compatible address and models. */
export function useLocalServices(enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.local,
    queryFn: () => commands.aiLocalServices(),
    enabled: enabled && isTauri(),
    staleTime: 0,
    retry: false,
  });
}

export const refreshLocal = () => queryClient.invalidateQueries({ queryKey: aiKeys.local });

/** The local service whose address is filled in, if any. */
export function useActiveLocalService(baseUrl: string) {
  const services = useLocalServices(true);
  const active = services.data?.find((s) => sameBaseUrl(s.baseUrl, baseUrl)) ?? null;
  return { services, active };
}

/**
 * Services that are ready to use right now (key saved, CLI installed and not signed out, local
 * server answering), plus the one in use, in the order of the service cards.
 */
export function useAiChoices(config: FullAiConfig | null): AiChoice[] {
  const keys = useAiSettings().data?.keys;
  const cli = useCliStatus(config?.enabled ?? false).data;
  const ollama = useOllamaStatus(config?.enabled ?? false).data;
  if (!config) return [];
  const out: AiChoice[] = [];
  for (const provider of PROVIDERS) {
    if (provider === "ollama") {
      if ((ollama?.running && ollama.models.length > 0) || config.provider === "ollama")
        out.push({ provider, access: "key" });
      continue;
    }
    if (hasCli(provider)) {
      const s = cli?.find((c) => c.id === CLI_OF[provider]);
      if (s?.installed && s.signedIn !== false) out.push({ provider, access: "cli" });
      if (keys?.[provider]) out.push({ provider, access: "key" });
      continue;
    }
    const url = config.compatibleBaseUrl;
    if (url && (keys?.compatible || isLocalUrl(url))) out.push({ provider, access: "key" });
  }
  if (!out.some((c) => sameChoice(config, c))) {
    out.push({ provider: config.provider, access: accessOf(config, config.provider) });
  }
  return out;
}
