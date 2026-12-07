import { useState } from "react";
import type { TFunction } from "i18next";
import { isTauri } from "@tauri-apps/api/core";
import {
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Download,
  ExternalLink,
  KeyRound,
  LoaderCircle,
  LogIn,
  Play,
  RefreshCw,
  SquareTerminal,
  UserRound,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openExternal } from "@/features/accounts/manager/openExternal";
import { InstallProgress } from "@/features/onboarding/setup/InstallProgress";
import {
  type AiAccess,
  type AiCliId,
  type AiCliModel,
  type AiCliStatus,
  type AiCliUsage,
  type AiInstallProgress,
  type AiInstallResult,
  commands,
  events,
  type LocalService,
} from "@/ipc";
import { cn } from "@/lib/utils";
import { CLI_NAMES, CLI_OF, type CliProvider, type FullAiConfig } from "./model";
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
  const effort = config.cliEfforts[provider];
  const models = s?.models ?? [];
  const efforts = effortsFor(models, model || (s?.defaultModel ?? ""));
  const entry = models.find((m) => m.id === (model || s?.defaultModel));

  const setModel = (next: string) => {
    const keep =
      effort === "" || effortsFor(models, next || (s?.defaultModel ?? "")).includes(effort);
    save({
      cliModels: { ...config.cliModels, [provider]: next },
      ...(keep ? {} : { cliEfforts: { ...config.cliEfforts, [provider]: "" } }),
    });
  };
  const setEffort = (next: string) =>
    save({ cliEfforts: { ...config.cliEfforts, [provider]: next } });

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
          <span className="text-[11px] text-muted-foreground">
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
        <>
          <AccountRow
            status={s}
            name={name}
            loginOpened={loginOpened}
            onLogin={() => void login()}
          />
          {s.signedIn === true && s.plan?.kind !== "apiKey" && (
            <UsageView id={id} name={name} usage={s.usage} />
          )}
        </>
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

      <CliModelPicker
        id={id}
        name={name}
        status={s}
        model={model}
        effort={effort}
        efforts={efforts}
        defaultEffort={entry?.defaultEffort ?? null}
        onModel={setModel}
        onEffort={setEffort}
      />
    </div>
  );
}

/** One button with the model and effort in use; the menu lists the models and an Effort submenu. */
function CliModelPicker({
  id,
  name,
  status,
  model,
  effort,
  efforts,
  defaultEffort,
  onModel,
  onEffort,
}: {
  id: AiCliId;
  name: string;
  status: AiCliStatus | undefined;
  model: string;
  effort: string;
  efforts: string[];
  defaultEffort: string | null;
  onModel: (m: string) => void;
  onEffort: (e: string) => void;
}) {
  const { t } = useTranslation();
  const models = status?.models ?? [];
  const known = model === "" || models.some((m) => m.id === model);
  const [custom, setCustom] = useState(!known);
  const defaultLabel = status?.defaultModel
    ? t("ai.cli.defaultModelNamed", { model: status.defaultModel })
    : t("ai.cli.defaultModel");
  const modelLabel =
    model === "" ? defaultLabel : (models.find((m) => m.id === model)?.label ?? model);
  const effortLabel =
    effort || (defaultEffort ? t("ai.cli.defaultEffort", { effort: defaultEffort }) : "");
  const noEffort =
    id === "gemini" || models.every((m) => m.efforts.length === 0)
      ? t("ai.cli.noEffort", { cli: name })
      : t("ai.cli.noEffortModel");

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="text-xs font-medium">{t("ai.model.label")}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="ml-auto max-w-[70%] justify-between">
              <span className="truncate">
                {modelLabel}
                {efforts.length > 0 && effortLabel && (
                  <span className="text-muted-foreground"> · {effortLabel}</span>
                )}
              </span>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <ModelItem label={defaultLabel} on={model === ""} onSelect={() => onModel("")} />
            {models.map((m) => (
              <ModelItem
                key={`ai-cli-model-${m.id}`}
                label={m.label}
                title={m.id}
                on={m.id === model}
                onSelect={() => {
                  setCustom(false);
                  onModel(m.id);
                }}
              />
            ))}
            {!known && <ModelItem label={model} on onSelect={() => setCustom(true)} />}
            <DropdownMenuSeparator />
            {efforts.length === 0 ? (
              <DropdownMenuItem disabled className="text-xs">
                {noEffort}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="text-xs">
                  {t("ai.cli.effort")}
                  <span className="ml-auto text-muted-foreground">
                    {effortLabel || t("ai.cli.defaultModel")}
                  </span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
                    {t("ai.cli.effortHint")}
                  </DropdownMenuLabel>
                  <ModelItem
                    label={
                      defaultEffort
                        ? t("ai.cli.defaultEffort", { effort: defaultEffort })
                        : t("ai.cli.defaultModel")
                    }
                    on={effort === ""}
                    onSelect={() => onEffort("")}
                  />
                  {efforts.map((e) => (
                    <ModelItem
                      key={`ai-cli-effort-${e}`}
                      label={e}
                      on={e === effort}
                      onSelect={() => onEffort(e)}
                    />
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="text-xs" onSelect={() => setCustom(true)}>
              {t("ai.cli.customModel")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {custom && (
        <ModelInput
          id="ai-cli-model"
          value={model}
          placeholder={t("ai.cli.modelPlaceholder")}
          onCommit={onModel}
        />
      )}
      <p className="text-[11px] text-muted-foreground">{t("ai.cli.modelHint")}</p>
    </div>
  );
}

function ModelItem({
  label,
  title,
  on,
  onSelect,
}: {
  label: string;
  title?: string;
  on: boolean;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem className="text-xs" title={title} onSelect={onSelect}>
      <span className="truncate">{label}</span>
      {on && <Check className="ml-auto text-primary" />}
    </DropdownMenuItem>
  );
}

/** Effort levels of `model`; for a model the app does not know, those every listed model has. */
function effortsFor(models: AiCliModel[], model: string): string[] {
  const entry = models.find((m) => m.id === model);
  if (entry) return entry.efforts;
  if (model !== "" || models.length === 0) return [];
  const withEffort = models.filter((m) => m.efforts.length > 0);
  return withEffort[0]?.efforts.filter((e) => withEffort.every((m) => m.efforts.includes(e))) ?? [];
}

function AccountRow({
  status,
  name,
  loginOpened,
  onLogin,
}: {
  status: AiCliStatus;
  name: string;
  loginOpened: boolean;
  onLogin: () => void;
}) {
  const { t } = useTranslation();
  const plan = status.plan;
  const signedIn = status.signedIn === true;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {signedIn ? (
          <span className="flex min-w-0 items-center gap-1.5 text-success">
            <CircleCheck className="size-3.5 shrink-0" />
            <span className="truncate">
              {status.account
                ? t("ai.cli.signedIn", { account: status.account })
                : t("ai.cli.signedInNoName")}
            </span>
          </span>
        ) : status.signedIn === false ? (
          <span className="flex items-center gap-1.5 text-warning">
            <CircleAlert className="size-3.5" />
            {t("ai.cli.signedOut")}
          </span>
        ) : null}
        {signedIn && plan && (
          <span
            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
            title={plan.name}
          >
            <UserRound className="size-3 text-muted-foreground" />
            {plan.kind ? t(`ai.cli.plan.${plan.kind}`) : plan.name}
            {plan.kind && plan.kind !== "apiKey" && (
              <span className="text-muted-foreground">({plan.name})</span>
            )}
          </span>
        )}
        <Button
          variant={signedIn ? "outline" : "default"}
          size="xs"
          className="ml-auto"
          onClick={onLogin}
        >
          <LogIn />
          {signedIn ? t("ai.cli.switchAccount") : t("ai.cli.login")}
        </Button>
      </div>
      {loginOpened ? (
        <p className="text-[11px] text-muted-foreground">{t("ai.cli.loginOpened")}</p>
      ) : !signedIn ? (
        <p className="text-[11px] text-muted-foreground">{t("ai.cli.loginHint", { cli: name })}</p>
      ) : status.id === "codex" ? (
        <p className="text-[11px] text-muted-foreground">{t("ai.cli.codexAccounts")}</p>
      ) : null}
    </div>
  );
}

function windowLabel(t: TFunction, minutes: number): string {
  if (minutes === 300) return t("ai.cli.usage.fiveHour");
  if (minutes === 10080) return t("ai.cli.usage.week");
  return t("ai.cli.usage.hours", { hours: Math.round(minutes / 60) });
}

function UsageView({ id, name, usage }: { id: AiCliId; name: string; usage: AiCliUsage | null }) {
  const { t, i18n } = useTranslation();
  if (id === "gemini") return null;
  if (!usage) {
    return (
      <p className="text-[11px] text-muted-foreground">
        {id === "codex" ? t("ai.cli.usage.noneCodex") : t("ai.cli.usage.noneClaude")}
      </p>
    );
  }
  const when = (ms: number) =>
    new Date(ms).toLocaleString(i18n.language, {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  return (
    <div className="space-y-1.5" data-testid="ai-cli-usage">
      <div className="text-xs font-medium">{t("ai.cli.usage.title")}</div>
      {usage.windows.map((w) => {
        const used = Math.min(100, Math.max(0, w.usedPercent ?? 0));
        return (
          <div key={`ai-usage-${w.minutes}`} className="space-y-0.5 text-[11px]">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span>{windowLabel(t, w.minutes)}</span>
              <span className={cn("tabular-nums", used >= 90 && "text-danger")}>
                {t("ai.cli.usage.used", { percent: Math.round(used) })}
              </span>
              {w.resetsAtMs !== null && (
                <span className="ml-auto text-muted-foreground">
                  {t("ai.cli.usage.resets", { time: when(w.resetsAtMs) })}
                </span>
              )}
            </div>
            <div
              className="h-1.5 overflow-hidden rounded bg-muted"
              role="meter"
              aria-label={windowLabel(t, w.minutes)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(used)}
            >
              <div
                className={cn("h-full", used >= 90 ? "bg-danger" : "bg-primary")}
                style={{ width: `${used}%` }}
              />
            </div>
          </div>
        );
      })}
      {usage.limitReached && <p className="text-[11px] text-danger">{t("ai.cli.usage.reached")}</p>}
      {usage.checkedAtMs !== null && (
        <p className="text-[11px] text-muted-foreground">
          {t("ai.cli.usage.checked", { cli: name, time: when(usage.checkedAtMs) })}
        </p>
      )}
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
