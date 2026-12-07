//! The vendors' own command-line tools as an alternative to an API key: Claude Code (`claude`),
//! Codex (`codex`) and Gemini CLI (`gemini`). Each runs signed in with the user's subscription,
//! so a commit message costs no API credit.
//!
//! The prompt goes in on stdin (no quoting problems, no length limit on the command line) and
//! the tool runs in an empty folder of its own, so it cannot read or change the repository.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, Instant};

use nanomgg_providers::CancellationToken;
use serde::{Deserialize, Serialize};
use specta::Type;

use super::AiError;
use super::config::AiProvider;
use super::ollama::{AiInstallProgress, AiInstallResult};
use crate::onboarding::{
    InstallPlan, ProbeEnv, ProgressTracker, SetupInstallOutcome, SetupPackageManager, TargetOs,
    classify, clean_output, command as no_window_command, find_in, run_tracked, which,
};

/// A model answer through a CLI is slower than the HTTP API (the tool starts, loads its
/// settings and may think first).
pub const RUN_TIMEOUT: Duration = Duration::from_secs(180);
const VERSION_TIMEOUT: Duration = Duration::from_secs(8);
pub const INSTALL_TIMEOUT: Duration = Duration::from_secs(15 * 60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AiCliId {
    Claude,
    Codex,
    Gemini,
}

impl AiCliId {
    pub const ALL: [Self; 3] = [Self::Claude, Self::Codex, Self::Gemini];

    pub fn for_provider(p: AiProvider) -> Option<Self> {
        match p {
            AiProvider::Anthropic => Some(Self::Claude),
            AiProvider::Openai => Some(Self::Codex),
            AiProvider::Gemini => Some(Self::Gemini),
            AiProvider::Ollama | AiProvider::Compatible => None,
        }
    }

    pub fn program(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Gemini => "gemini",
        }
    }

    pub fn npm_package(self) -> &'static str {
        match self {
            Self::Claude => "@anthropic-ai/claude-code",
            Self::Codex => "@openai/codex",
            Self::Gemini => "@google/gemini-cli",
        }
    }

    pub fn docs_url(self) -> &'static str {
        match self {
            Self::Claude => "https://docs.anthropic.com/en/docs/claude-code/setup",
            Self::Codex => "https://github.com/openai/codex",
            Self::Gemini => "https://github.com/google-gemini/gemini-cli",
        }
    }

    /// What to run in a terminal to sign in.
    fn login_args(self) -> &'static [&'static str] {
        match self {
            Self::Codex => &["login"],
            // Both ask for a sign-in on their first run.
            Self::Claude | Self::Gemini => &[],
        }
    }
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AiCliStatus {
    pub id: AiCliId,
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    /// `npm` was found, so "Install" can run `npm install -g`.
    pub can_install: bool,
    pub install_command: String,
    pub docs_url: String,
}

/// Folders the tools install into that may be missing from the app's `PATH`.
fn extra_dirs(env: &ProbeEnv) -> Vec<PathBuf> {
    let home = std::env::var_os(if env.os == TargetOs::Windows {
        "USERPROFILE"
    } else {
        "HOME"
    })
    .map(PathBuf::from);
    let mut dirs = Vec::new();
    if env.os == TargetOs::Windows {
        if let Some(app_data) = std::env::var_os("APPDATA") {
            dirs.push(PathBuf::from(app_data).join("npm"));
        }
        dirs.extend(env.program_files.iter().map(|p| p.join("nodejs")));
    } else {
        dirs.extend(env.unix_dirs.iter().cloned());
    }
    if let Some(home) = home {
        dirs.push(home.join(".local").join("bin"));
        dirs.push(home.join(".claude").join("local"));
        dirs.push(home.join(".npm-global").join("bin"));
        dirs.push(home.join(".bun").join("bin"));
        dirs.push(home.join(".volta").join("bin"));
    }
    dirs
}

pub fn locate(name: &str, env: &ProbeEnv) -> Option<PathBuf> {
    which(name, env).or_else(|| extra_dirs(env).iter().find_map(|d| find_in(d, name, env)))
}

/// Runs `program args`, feeding `stdin`, until it exits, `timeout` passes or `cancel` fires.
/// Returns `(exit code, stdout, stderr)`.
pub(super) fn run(
    program: &Path,
    args: &[String],
    cwd: Option<&Path>,
    stdin: Option<&str>,
    timeout: Duration,
    cancel: &dyn Fn() -> bool,
) -> Result<(Option<i32>, String, String), AiError> {
    let mut cmd = no_window_command(program);
    cmd.args(args);
    if let Some(cwd) = cwd {
        cmd.current_dir(cwd);
    }
    if stdin.is_some() {
        cmd.stdin(Stdio::piped());
    }
    // Plain output: no colors, no spinners.
    cmd.env("NO_COLOR", "1").env("CI", "1").env("TERM", "dumb");
    let mut child = cmd
        .spawn()
        .map_err(|e| AiError::internal(format!("could not start {}: {e}", program.display())))?;
    if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
        let text = text.to_owned();
        std::thread::spawn(move || {
            let _ = pipe.write_all(text.as_bytes());
        });
    }
    let read = |pipe: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut p) = pipe {
                let _ = p.read_to_end(&mut buf);
            }
            String::from_utf8_lossy(&buf).into_owned()
        })
    };
    let out = read(child.stdout.take().map(|p| Box::new(p) as _));
    let err = read(child.stderr.take().map(|p| Box::new(p) as _));
    let started = Instant::now();
    let code = loop {
        if let Some(status) = child
            .try_wait()
            .map_err(|e| AiError::internal(e.to_string()))?
        {
            break status.code();
        }
        if cancel() {
            let _ = child.kill();
            let _ = child.wait();
            return Err(AiError::Cancelled {
                message: "cancelled".into(),
            });
        }
        if started.elapsed() > timeout {
            let _ = child.kill();
            let _ = child.wait();
            return Err(AiError::Timeout {
                message: format!("no answer within {} seconds", timeout.as_secs()),
            });
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    Ok((
        code,
        out.join().unwrap_or_default(),
        err.join().unwrap_or_default(),
    ))
}

fn version_of(path: &Path) -> Option<String> {
    let (code, out, _) = run(
        path,
        &["--version".to_owned()],
        None,
        None,
        VERSION_TIMEOUT,
        &|| false,
    )
    .ok()?;
    if code != Some(0) {
        return None;
    }
    out.lines()
        .map(str::trim)
        .find(|l| !l.is_empty())
        .map(|l| l.chars().take(80).collect())
}

pub fn status(id: AiCliId, env: &ProbeEnv) -> AiCliStatus {
    let path = locate(id.program(), env);
    let version = path.as_deref().and_then(version_of);
    AiCliStatus {
        id,
        installed: path.is_some(),
        path: path.map(|p| p.display().to_string()),
        version,
        can_install: locate("npm", env).is_some(),
        install_command: format!("npm install -g {}", id.npm_package()),
        docs_url: id.docs_url().into(),
    }
}

/// The empty folder the tools run in.
fn work_dir() -> Result<PathBuf, AiError> {
    let dir = std::env::temp_dir().join("nanomgg-ai-cli");
    std::fs::create_dir_all(&dir).map_err(|e| AiError::internal(e.to_string()))?;
    Ok(dir)
}

fn valid_model(model: &str) -> bool {
    model.len() <= 120
        && model.chars().all(|c| {
            c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/' | ':' | '[' | ']')
        })
}

/// Arguments for one non-interactive answer; `answer_file` is where Codex writes its last
/// message.
fn args_for(id: AiCliId, model: &str, answer_file: &Path) -> Vec<String> {
    let mut args: Vec<String> = match id {
        Id::Claude => vec!["-p".into(), "--output-format".into(), "text".into()],
        Id::Codex => vec![
            "exec".into(),
            "--skip-git-repo-check".into(),
            "--sandbox".into(),
            "read-only".into(),
            "--color".into(),
            "never".into(),
            "--output-last-message".into(),
            answer_file.display().to_string(),
        ],
        Id::Gemini => vec![
            "-p".into(),
            "Follow the instructions given on standard input and reply with the answer only."
                .into(),
        ],
    };
    if !model.is_empty() {
        args.push(if id == Id::Codex { "-m" } else { "--model" }.into());
        args.push(model.into());
    }
    if id == Id::Codex {
        // Read the prompt from stdin.
        args.push("-".into());
    }
    args
}

use AiCliId as Id;

/// Turns a failed run into an error the UI can explain.
fn classify_failure(id: AiCliId, code: Option<i32>, stdout: &str, stderr: &str) -> AiError {
    let text = format!("{stderr}\n{stdout}");
    let lower = text.to_ascii_lowercase();
    let detail = {
        let t = nanomgg_logging::redact(text.trim()).into_owned();
        let tail: Vec<&str> = t.lines().rev().take(6).collect();
        let joined = tail.into_iter().rev().collect::<Vec<_>>().join("\n");
        joined.chars().take(400).collect::<String>()
    };
    let signed_out = [
        "not logged in",
        "please log in",
        "please login",
        "login required",
        "run `codex login`",
        "codex login",
        "/login",
        "authenticate",
        "unauthorized",
        "invalid api key",
        "auth method",
        "no credentials",
    ]
    .iter()
    .any(|n| lower.contains(n));
    if signed_out {
        return AiError::CliSignedOut {
            message: detail,
            cli: id,
        };
    }
    if ["rate limit", "usage limit", "quota", "too many requests"]
        .iter()
        .any(|n| lower.contains(n))
    {
        return AiError::RateLimited { message: detail };
    }
    if lower.contains("model") && (lower.contains("not found") || lower.contains("not supported")) {
        return AiError::ModelNotFound {
            message: detail,
            model: String::new(),
        };
    }
    AiError::Service {
        message: if detail.is_empty() {
            format!("{} exited with code {}", id.program(), code.unwrap_or(-1))
        } else {
            detail
        },
        status: 0,
    }
}

/// Codex's answer file, removed when dropped.
struct AnswerFile(PathBuf);

impl Drop for AnswerFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// One answer from the CLI of `provider`: `system` rules and `user` text are sent together.
pub async fn ask(
    provider: AiProvider,
    model: &str,
    system: &str,
    user: &str,
    cancel: &CancellationToken,
) -> Result<String, AiError> {
    let id = AiCliId::for_provider(provider)
        .ok_or_else(|| AiError::invalid("this service has no command-line tool"))?;
    if !valid_model(model) {
        return Err(AiError::invalid("model name is not valid"));
    }
    let prompt = format!(
        "{system}\n\n---\n\n{user}\n\n---\nAnswer directly. Do not run commands, read files or \
         use tools."
    );
    let model = model.to_owned();
    let cancel = cancel.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let env = ProbeEnv::current();
        let path = locate(id.program(), &env).ok_or_else(|| AiError::CliMissing {
            message: format!("{} was not found on this computer", id.program()),
            cli: id,
        })?;
        let dir = work_dir()?;
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos());
        let answer = AnswerFile(dir.join(format!("answer-{}-{stamp}.txt", std::process::id())));
        let args = args_for(id, &model, &answer.0);
        tracing::info!(cli = id.program(), model = %model, bytes = prompt.len(), "ai cli request");
        let (code, stdout, stderr) = run(
            &path,
            &args,
            Some(&dir),
            Some(&prompt),
            RUN_TIMEOUT,
            &|| cancel.is_cancelled(),
        )?;
        if code != Some(0) {
            return Err(classify_failure(id, code, &stdout, &stderr));
        }
        let text = if id == Id::Codex {
            std::fs::read_to_string(&answer.0).unwrap_or_default()
        } else {
            stdout
        };
        let text = text.trim().to_owned();
        if text.is_empty() {
            return Err(AiError::EmptyAnswer {
                message: "the command-line tool returned an empty answer".into(),
            });
        }
        Ok(text)
    })
    .await
    .map_err(|e| AiError::internal(e.to_string()))?
}

/// `npm install -g <package>` with the setup's progress reading.
pub fn install(
    id: AiCliId,
    cancel: &AtomicBool,
    emit: &mut dyn FnMut(AiInstallProgress),
) -> AiInstallResult {
    let env = ProbeEnv::current();
    let Some(npm) = locate("npm", &env) else {
        return AiInstallResult {
            outcome: SetupInstallOutcome::ManagerMissing,
            manager: Some(SetupPackageManager::Npm),
            command: None,
            exit_code: None,
            output: String::new(),
        };
    };
    let plan = InstallPlan {
        manager: SetupPackageManager::Npm,
        program: npm,
        args: vec!["install", "-g", id.npm_package()],
    };
    let result = |outcome, exit_code, output: String| AiInstallResult {
        outcome,
        manager: Some(SetupPackageManager::Npm),
        command: Some(plan.display()),
        exit_code,
        output,
    };
    let mut on_progress = |t: &ProgressTracker| emit(AiInstallProgress::of(t));
    tracing::info!(command = %plan.display(), "ai cli install started");
    match run_tracked(&plan, cancel, INSTALL_TIMEOUT, &mut on_progress) {
        Err(e) => result(SetupInstallOutcome::Failed, None, e.to_string()),
        Ok(out) => {
            let outcome = if out.cancelled {
                SetupInstallOutcome::Cancelled
            } else if out.timed_out {
                SetupInstallOutcome::TimedOut
            } else {
                classify(plan.manager, out.exit_code, &out.text)
            };
            tracing::info!(?outcome, code = ?out.exit_code, "ai cli install finished");
            result(outcome, out.exit_code, clean_output(&out.text))
        }
    }
}

/// Opens a terminal window running the tool's sign-in.
pub fn open_login(id: AiCliId) -> Result<(), AiError> {
    let env = ProbeEnv::current();
    let path = locate(id.program(), &env).ok_or_else(|| AiError::CliMissing {
        message: format!("{} was not found on this computer", id.program()),
        cli: id,
    })?;
    let line = std::iter::once(format!("\"{}\"", path.display()))
        .chain(id.login_args().iter().map(|a| (*a).to_owned()))
        .collect::<Vec<_>>()
        .join(" ");
    let spawned = match env.os {
        TargetOs::Windows => {
            let comspec =
                std::env::var_os("COMSPEC").map_or_else(|| PathBuf::from("cmd.exe"), PathBuf::from);
            // `start` opens a new console window; `/k` keeps it open after the sign-in.
            std::process::Command::new(comspec)
                .args(["/c", "start", "", "cmd", "/k"])
                .arg(&line)
                .current_dir(work_dir()?)
                .spawn()
        }
        TargetOs::Macos => {
            let script = format!(
                "tell application \"Terminal\" to do script \"{}\"\ntell application \"Terminal\" to activate",
                line.replace('\\', "\\\\").replace('"', "\\\"")
            );
            std::process::Command::new("/usr/bin/osascript")
                .args(["-e", &script])
                .spawn()
        }
        TargetOs::Linux => {
            let terminal = ["x-terminal-emulator", "gnome-terminal", "konsole", "xterm"]
                .into_iter()
                .find_map(|t| which(t, &env));
            match terminal {
                Some(t) => std::process::Command::new(t)
                    .args(["-e", "sh", "-c", &format!("{line}; exec $SHELL")])
                    .spawn(),
                None => {
                    return Err(AiError::invalid(format!(
                        "no terminal found: run `{}` in a terminal to sign in",
                        id.program()
                    )));
                }
            }
        }
    };
    spawned
        .map(|_| ())
        .map_err(|e| AiError::internal(format!("could not open a terminal: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_reads_stdin_and_writes_the_answer_file() {
        let args = args_for(Id::Codex, "gpt-5-mini", Path::new("/tmp/a.txt"));
        assert_eq!(args.first().map(String::as_str), Some("exec"));
        assert!(
            args.windows(2)
                .any(|w| w[0] == "--output-last-message" && w[1] == "/tmp/a.txt")
        );
        assert!(
            args.windows(2)
                .any(|w| w[0] == "-m" && w[1] == "gpt-5-mini")
        );
        assert_eq!(args.last().map(String::as_str), Some("-"));
    }

    #[test]
    fn empty_model_uses_the_tool_default() {
        let args = args_for(Id::Claude, "", Path::new("x"));
        assert!(!args.iter().any(|a| a == "--model"));
    }

    #[test]
    fn model_names_with_shell_characters_are_refused() {
        assert!(valid_model("claude-haiku-4-5"));
        assert!(valid_model("sonnet[1m]"));
        assert!(!valid_model("haiku && del *"));
        assert!(!valid_model("a\"b"));
    }

    #[test]
    fn signed_out_output_is_recognised() {
        let e = classify_failure(
            Id::Codex,
            Some(1),
            "",
            "Error: Not logged in. Run codex login",
        );
        assert!(matches!(e, AiError::CliSignedOut { cli: Id::Codex, .. }));
        let e = classify_failure(Id::Claude, Some(1), "something broke", "");
        assert!(matches!(e, AiError::Service { .. }));
    }
}
