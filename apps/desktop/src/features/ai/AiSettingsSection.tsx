import { MessageSquareText, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { useUi } from "@/stores/ui";
import { choiceName, modelOf, sameChoice, serviceName, withChoice } from "./model";
import { saveAiConfig, useAiChoices, useAiConfig } from "./queries";
import { openAiSettings } from "./store";
import { openAiHelp } from "./help/store";

/** Settings -> "Gợi ý commit bằng AI": on/off, current service, entry to the AI settings. */
export function AiSettingsSection() {
  const { t } = useTranslation();
  const config = useAiConfig();
  const enabled = config?.enabled ?? false;
  const choices = useAiChoices(config);

  return (
    <div className="space-y-2" data-testid="ai-settings">
      <div className="text-xs font-semibold">{t("ai.settings.title")}</div>
      <div className="flex items-start gap-3 rounded-md border p-3 text-xs">
        <label htmlFor="settings-ai" className="grid flex-1 cursor-pointer gap-0.5">
          <span className="font-medium">{t("ai.settings.enable")}</span>
          <span className="text-[11px] text-muted-foreground">
            {config && enabled
              ? t("ai.settings.using", {
                  service: serviceName(config),
                  model: modelOf(config, t("ai.cli.defaultModel")),
                })
              : t("ai.settings.hint")}
          </span>
        </label>
        <Switch
          id="settings-ai"
          checked={enabled}
          disabled={!config}
          onCheckedChange={(on) => {
            if (!config) return;
            void saveAiConfig({ ...config, enabled: on });
            // First time on: show where to pick the service.
            if (on) {
              useUi.getState().setSettingsOpen(false);
              openAiSettings();
            }
          }}
          className="mt-0.5"
        />
      </div>
      {config && enabled && choices.length > 1 && (
        <div className="space-y-1">
          <div id="settings-ai-switch" className="text-[11px] text-muted-foreground">
            {t("ai.settings.switch")}
          </div>
          <div
            className="flex flex-wrap gap-1"
            role="radiogroup"
            aria-labelledby="settings-ai-switch"
          >
            {choices.map((c) => {
              const on = sameChoice(config, c);
              return (
                <button
                  key={`ai-choice-${c.provider}-${c.access}`}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    if (!on) void saveAiConfig(withChoice(config, c));
                  }}
                  className={cn(
                    "rounded-md border px-2 py-1 text-[11px] transition-colors hover:bg-accent",
                    on && "border-primary bg-accent font-medium",
                  )}
                >
                  {choiceName(config, c)}
                </button>
              );
            })}
          </div>
        </div>
      )}
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => {
          useUi.getState().setSettingsOpen(false);
          openAiSettings();
        }}
      >
        <Settings2 />
        {t("ai.settings.open")}
      </Button>
      {enabled && (
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => {
            useUi.getState().setSettingsOpen(false);
            openAiHelp();
          }}
        >
          <MessageSquareText />
          {t("aiHelp.history")}
        </Button>
      )}
    </div>
  );
}
