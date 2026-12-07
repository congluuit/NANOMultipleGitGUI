/**
 * Dev-only fake AI for the web mock, added with `&ai`: Ollama is set up, "Hỏi AI" appears on
 * error notices and answers after a moment. Chats live in memory (gone on reload).
 */
import type { AiChat, AiChatMessage } from "@/ipc";

type Handler = (args: Record<string, unknown>) => unknown;

const ANSWER = [
  "Remote **origin** đang gắn với tài khoản GitLab, nên app không gửi thông tin đăng nhập tới github.com.",
  "",
  "1. Bấm nút `Dùng Pret cho origin` trên thông báo lỗi.",
  "2. Bấm Push lại.",
  "",
  "Nếu muốn làm bằng lệnh:",
  "```",
  "git push origin main",
  "```",
].join(String.fromCharCode(10));

let chats: AiChat[] = [];
const KEYS = { openai: false, anthropic: false, gemini: false, compatible: false };
let aiConfig: Record<string, unknown> = {
  enabled: true,
  provider: "ollama",
  models: { ollama: "qwen2.5-coder:3b" },
};

export function aiHandlers(): Record<string, Handler> {
  return {
    ai_settings: () => ({ config: aiConfig, keys: KEYS }),
    ai_settings_save: (a) => {
      aiConfig = a.config as Record<string, unknown>;
      return { config: aiConfig, keys: KEYS };
    },
    ai_chat_list: () => chats,
    ai_chat_send: (a) =>
      new Promise((resolve) =>
        setTimeout(() => {
          const now = Date.now();
          const start = a.start as { title: string; context: string; repoName: string | null };
          const old = chats.find((c) => c.id === a.chatId);
          const context = old?.context ?? start.context;
          // Like a real model: the buttons the app offered, by id, on the last line.
          const ids = ["fix1", "fetch"].filter((id) => context.includes(`[${id}]`));
          const answer = ids.length
            ? [ANSWER, `ACTIONS: ${ids.join(", ")}`].join(String.fromCharCode(10))
            : ANSWER;
          const messages: AiChatMessage[] = [
            ...(old?.messages ?? []),
            { role: "user", content: a.message as string, at: now },
            {
              role: "assistant",
              content: old ? "Đúng vậy, cứ làm theo các bước trên." : answer,
              at: now,
            },
          ];
          const chat: AiChat = old
            ? { ...old, messages, updatedAt: now }
            : {
                id: `chat-${now}`,
                title: start.title,
                context: start.context,
                repoName: start.repoName,
                provider: "ollama",
                model: "qwen2.5-coder:3b",
                createdAt: now,
                updatedAt: now,
                messages,
              };
          chats = [chat, ...chats.filter((c) => c.id !== chat.id)];
          resolve(chat);
        }, 1200),
      ),
    ai_describe_repo: () =>
      new Promise((resolve) =>
        setTimeout(
          () => resolve("Backend API quản lý đăng nhập và phiên làm việc cho ứng dụng của Acme"),
          900,
        ),
      ),
    ai_cli_status: () =>
      (["claude", "codex", "gemini"] as const).map((id) => ({
        id,
        installed: id !== "gemini",
        path: id === "gemini" ? null : `C:/Users/dev/AppData/Roaming/npm/${id}.cmd`,
        version:
          id === "claude" ? "2.1.0 (Claude Code)" : id === "codex" ? "codex-cli 0.40.0" : null,
        canInstall: true,
        installCommand: `npm install -g ${id}`,
        docsUrl: "https://example.com",
      })),
    ai_local_services: () => [
      {
        id: "ollama",
        installed: true,
        running: true,
        baseUrl: "http://localhost:11434/v1",
        models: ["llama3.2:latest", "qwen2.5-coder:1.5b"],
        cliPath: "ollama",
      },
      {
        id: "lmstudio",
        installed: true,
        running: false,
        baseUrl: "http://localhost:1234/v1",
        models: ["qwen2.5-coder-7b-instruct"],
        cliPath: "lms",
      },
    ],
    ai_chat_delete: (a) => (chats = chats.filter((c) => c.id !== a.id)),
    ai_chat_delete_all: () => (chats = []),
  };
}
