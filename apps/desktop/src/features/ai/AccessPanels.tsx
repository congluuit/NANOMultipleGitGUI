import { useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  CircleCheck,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  LogIn,
  Play,
  RefreshCw,
  SquareTerminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { openExternal } from "@/features/accounts/manager/openExternal";
import { InstallProgress } from "@/features/onboarding/setup/InstallProgress";
import {
  type AiAccess,
  type AiCliStatus,
  type AiInstallProgress,
  type AiInstallResult,
  commands,
  events,
  type LocalService,
} from "@/ipc";
import { cn } from "@/lib/utils";
import { CLI_MODELS, CLI_NAMES, CLI_OF, type CliProvider, type FullAiConfig } from "./model";
import { refreshCli, refreshLocal, useActiveLocalService, useCliStatus } from "./queries";
import { aiErrorText } from "./suggest";

const INSTALL_OK = new Set<AiInstallResult["outcome"]>(["installed", "alreadyInstalled"]);

/** "API key" or "Command-line tool" for OpenAI, Anthropic and Gemini. */
export function AccessToggle({
  provider,
  config,
  save,
}: {
  provider: CliProvider;
  config: FullAiConfig;
  save: (patch: Partial<FullAiConfig>) => void;
}) {
  const { t } = useTranslation();
  const access = config.access[provider];
  const cli = CLI_NAMES[CLI_OF[provider]];
  const options: { value: AiAccess; label: string; hint: string; icon: typeof KeyRound }[] = [
    { value: "key", label: t("ai.access.key"), hint: t("ai.access.keyHint"), icon: KeyRound },
    {
      value: "cli",
      label: t("ai.access.cli", { cli }),
      hint: t("ai.access.cliHint"),
      icon: SquareTerminal,
    },
  ];
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-medium">{t("ai.access.title")}</div>
      <div
        className="grid gap-2 sm:grid-cols-2"
        role="radiogroup"
        aria-label={t("ai.access.title")}
      >
        {options.map((o) => (
          <button
            key={`ai-access-${o.value}`}
            type="button"
            role="radio"
            aria-checked={access === o.value}
            onClick={() => save({ access: { ...config.access, [provider]: o.value } })}
            className={cn(
              "rounded-md border p-2.5 text-left text-xs transition-colors hover:bg-accent",
              access === o.value && "border-primary ring-1 ring-primary",
            )}
          >
            <div className="flex items-center gap-1.5 font-medium">
              <o.icon className="size-3.5 text-muted-foreground" />
              {o.label}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">{o.hint}</div>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The tool is installed and signed in? Install it with npm, open its sign-in, pick a model. */
export function CliPanel({
  provider,
  config,
  save,
}: {
  provider: CliProvider;
  config: FullAiConfig;
  save: (patch: Partial<FullAiConfig>) => void;
}) {
  const { t } = useTranslation();
  const status = useCliStatus(true);
  const id = CLI_OF[provider];
  const name = CLI_NAMES[id];
  const s = status.data?.find((c) => c.id === id);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<AiInstallProgress | null>(null);
  const [result, setResult] = useState<AiInstallResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loginOpened, setLoginOpened] = useState(false);
  const model = config.cliModels[provider];
  const suggestions = CLI_MODELS[provider];

  const install = async () => {
    setInstalling(true);
    setResult(null);
    setProgress(null);
    setError(null);
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await events.aiInstallProgress.listen(({ payload }) => setProgress(payload));
      const r = await commands.aiCliInstall(id);
      setResult(r);
      if (INSTALL_OK.has(r.outcome)) await refreshCli();
    } catch (e) {
      setError(aiErrorText(t, e));
    } finally {
      unlisten?.();
      setInstalling(false);
      setProgress(null);
    }
  };

  const login = async () => {
    setError(null);
    try {
      await commands.aiCliLogin(id);
      setLoginOpened(true);
    } catch (e) {
      setError(aiErrorText(t, e));
    }
  };

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <SquareTerminal className="size-3.5 text-muted-foreground" />
        <span className="text-xs font-semibold">{name}</span>
        {s?.installed && (
          <span className="flex items-center gap-1 text-[11px] text-success">
            <CircleCheck className="size-3" />
            {s.version ? t("ai.cli.foundVersion", { version: s.version }) : t("ai.cli.found")}
          </span>
        )}
        <Button
          variant="outline"
          size="xs"
          className="ml-auto"
          disabled={status.isFetching || installing}
          onClick={() => void refreshCli()}
        >
          <RefreshCw className={cn(status.isFetching && "animate-spin")} />
          {t("ai.cli.recheck")}
        </Button>
      </div>

      {!isTauri() && !s ? (
        <p className="text-xs text-muted-foreground">{t("common.backendBrowser")}</p>
      ) : status.isPending ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" />
          {t("ai.cli.checking")}
        </p>
      ) : !s?.installed ? (
        <NotInstalled
          status={s}
          name={name}
          installing={installing}
          progress={progress}
          onInstall={() => void install()}
          onCancel={() => void commands.aiOllamaInstallCancel()}
        />
      ) : (
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted-foreground">
            {t("ai.cli.loginHint", { cli: name })}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="sm" onClick={() => void login()}>
              <LogIn />
              {t("ai.cli.login")}
            </Button>
            {loginOpened && (
              <span className="text-[11px] text-muted-foreground">{t("ai.cli.loginOpened")}</span>
            )}
          </div>
        </div>
      )}

      {result && !INSTALL_OK.has(result.outcome) && (
        <div className="space-y-1">
          <p className="text-[11px] text-danger">
            {result.outcome === "managerMissing"
              ? t("ai.cli.npmMissing")
              : t(`setup.install.outcome.${result.outcome}`, { manager: "npm" })}
          </p>
          {result.output && (
            <details className="text-[11px]">
              <summary className="cursor-pointer text-muted-foreground">
                {t("setup.install.details")}
              </summary>
              <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted p-2 whitespace-pre-wrap">
                {result.command ? `$ ${result.command}\n` : ""}
                {result.output}
              </pre>
            </details>
          )}
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}

      <div className="space-y-1.5">
        <label htmlFor="ai-cli-model" className="text-xs font-medium">
          {t("ai.model.label")}
        </label>
        <ModelInput
          id="ai-cli-model"
          value={model}
          placeholder={t("ai.cli.defaultModel")}
          onCommit={(v) => save({ cliModels: { ...config.cliModels, [provider]: v } })}
        />
        <div className="flex flex-wrap gap-1">
          <Button
            variant={model === "" ? "secondary" : "outline"}
            size="xs"
            onClick={() => save({ cliModels: { ...config.cliModels, [provider]: "" } })}
          >
            {t("ai.cli.defaultModel")}
          </Button>
          {suggestions.map((m) => (
            <Button
              key={`ai-cli-model-${m}`}
              variant={m === model ? "secondary" : "outline"}
              size="xs"
              onClick={() => save({ cliModels: { ...config.cliModels, [provider]: m } })}
            >
              {m}
            </Button>
          ))}
        </div>
        <p className="text-[11px] text-muted-foreground">{t("ai.cli.modelHint")}</p>
      </div>
    </div>
  );
}

function NotInstalled({
  status,
  name,
  installing,
  progress,
  onInstall,
  onCancel,
}: {
  status: AiCliStatus | undefined;
  name: string;
  installing: boolean;
  progress: AiInstallProgress | null;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <p className="text-xs">{t("ai.cli.missing", { cli: name })}</p>
      {installing ? (
        <InstallProgress manager="npm" progress={progress} onCancel={onCancel} />
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {status?.canInstall ? (
            <Button size="sm" onClick={onInstall}>
              <Download />
              {t("ai.cli.install", { cli: name })}
            </Button>
          ) : (
            <span className="text-[11px] text-muted-foreground">{t("ai.cli.npmMissing")}</span>
          )}
          {status && (
            <Button
              variant="link"
              size="xs"
              className="h-auto px-0"
              onClick={() => void openExternal(status.docsUrl)}
            >
              <ExternalLink />
              {t("ai.cli.docs")}
            </Button>
          )}
        </div>
      )}
      {status && (
        <p className="font-mono text-[11px] text-muted-foreground">{status.installCommand}</p>
      )}
    </div>
  );
}

/** Text field saved on blur / Enter. */
function ModelInput({
  id,
  value,
  placeholder,
  list,
  onCommit,
}: {
  id: string;
  value: string;
  placeholder?: string;
  list?: string;
  onCommit: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setText(value);
  }
  const commit = () => {
    if (text.trim() !== value) onCommit(text.trim());
  };
  return (
    <input
      id={id}
      list={list}
      value={text}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
      }}
      className="h-8 w-full rounded-md border bg-background px-2 text-xs focus:border-primary focus:outline-none"
    />
  );
}

const LOCAL_NAMES: Record<LocalService["id"], string> = {
  ollama: "Ollama",
  lmstudio: "LM Studio",
};

/**
 * Ollama / LM Studio found on this computer: one click fills the address and picks a model
 * from the ones already downloaded.
 */
export function LocalServicesPicker({
  config,
  save,
}: {
  config: FullAiConfig;
  save: (patch: Partial<FullAiConfig>) => void;
}) {
  const { t } = useTranslation();
  const { services, active } = useActiveLocalService(config.compatibleBaseUrl);
  const [starting, setStarting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const found = services.data?.filter((s) => s.installed) ?? [];

  const use = (s: LocalService) => {
    const keep = s.models.includes(config.models.compatible);
    save({
      compatibleBaseUrl: s.baseUrl,
      models: {
        ...config.models,
        compatible: keep ? config.models.compatible : (s.models[0] ?? ""),
      },
    });
  };

  const start = async (s: LocalService) => {
    setStarting(s.id);
    setError(null);
    try {
      await commands.aiLocalStart(s.id);
      // Give the server a moment before listing its models.
      await new Promise((r) => setTimeout(r, 1500));
      await refreshLocal();
    } catch (e) {
      setError(aiErrorText(t, e));
    } finally {
      setStarting(null);
    }
  };

  if (!isTauri()) return null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="text-xs font-medium">{t("ai.local.title")}</div>
        <Button
          variant="outline"
          size="xs"
          className="ml-auto"
          disabled={services.isFetching}
          onClick={() => void refreshLocal()}
        >
          <RefreshCw className={cn(services.isFetching && "animate-spin")} />
          {t("ai.local.rescan")}
        </Button>
      </div>
      {services.isPending ? (
        <p className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <LoaderCircle className="size-3.5 animate-spin" />
          {t("ai.local.scanning")}
        </p>
      ) : found.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{t("ai.local.none")}</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {found.map((s) => {
            const selected = active?.id === s.id;
            return (
              <div
                key={`ai-local-${s.id}`}
                className={cn(
                  "space-y-1.5 rounded-md border p-2.5 text-xs",
                  selected && "border-primary ring-1 ring-primary",
                )}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  {LOCAL_NAMES[s.id]}
                  <span
                    className={cn(
                      "ml-auto text-[10px] font-normal",
                      s.running ? "text-success" : "text-muted-foreground",
                    )}
                  >
                    {s.running ? t("ai.local.running") : t("ai.local.stopped")}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {t("ai.local.models", { count: s.models.length })}
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="xs"
                    variant={selected ? "secondary" : "default"}
                    disabled={selected}
                    onClick={() => use(s)}
                  >
                    {selected ? t("ai.local.inUse") : t("ai.local.use")}
                  </Button>
                  {!s.running && (
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={starting !== null}
                      onClick={() => void start(s)}
                    >
                      {starting === s.id ? <LoaderCircle className="animate-spin" /> : <Play />}
                      {t("ai.local.start")}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
