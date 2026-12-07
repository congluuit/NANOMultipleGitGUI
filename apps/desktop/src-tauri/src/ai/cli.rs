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
use serde_json::Value;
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
const AUTH_TIMEOUT: Duration = Duration::from_secs(15);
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
    /// `None` when the tool gives no way to tell.
    pub signed_in: Option<bool>,
    /// Who is signed in ("name@example.com, team"), when the tool says.
    pub account: Option<String>,
    /// Models the tool offers, best known first.
    pub models: Vec<AiCliModel>,
    /// The tool's own default model (from its settings), when set.
    pub default_model: Option<String>,
    /// Plan of the signed-in account: personal or business (one email can have both).
    pub plan: Option<AiCliPlan>,
    /// How much of the plan's limits is used, as the tool last recorded it.
    pub usage: Option<AiCliUsage>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum AiCliPlanKind {
    Personal,
    Business,
    /// Signed in with an API key: paid per use, no plan limits.
    ApiKey,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AiCliPlan {
    /// `None` for a plan name the app does not know.
    pub kind: Option<AiCliPlanKind>,
    /// The vendor's own name for it ("plus", "team", "max").
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AiCliUsageWindow {
    /// Length of the limit window: 300 is the 5 hour limit, 10080 the weekly one.
    pub minutes: u32,
    pub used_percent: f64,
    pub resets_at_ms: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AiCliUsage {
    /// When the tool recorded these numbers (they change only when it runs).
    pub checked_at_ms: Option<i64>,
    pub windows: Vec<AiCliUsageWindow>,
    /// A limit is used up: requests fail until it resets.
    pub limit_reached: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AiCliModel {
    pub id: String,
    pub label: String,
    /// Effort levels the model accepts; empty when the tool has no effort setting.
    pub efforts: Vec<String>,
    pub default_effort: Option<String>,
}

impl AiCliModel {
    fn new(id: &str, label: &str, efforts: &[&str], default_effort: Option<&str>) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            efforts: efforts.iter().map(|e| (*e).to_owned()).collect(),
            default_effort: default_effort.map(str::to_owned),
        }
    }
}

/// Folders the tools install into that may be missing from the app's `PATH`.
fn home_dir(env: &ProbeEnv) -> Option<PathBuf> {
    std::env::var_os(if env.os == TargetOs::Windows {
        "USERPROFILE"
    } else {
        "HOME"
    })
    .map(PathBuf::from)
}

fn extra_dirs(env: &ProbeEnv) -> Vec<PathBuf> {
    let home = home_dir(env);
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

const CLAUDE_EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

/// `codex login status`: "Logged in using ChatGPT" or "Not logged in".
fn parse_codex_login(code: Option<i32>, text: &str) -> (Option<bool>, Option<String>) {
    let lower = text.to_ascii_lowercase();
    if lower.contains("not logged in") {
        return (Some(false), None);
    }
    if code == Some(0) && lower.contains("logged in") {
        let how = text
            .lines()
            .find_map(|l| l.split_once("using ").map(|(_, w)| w.trim().to_owned()))
            .filter(|w| !w.is_empty());
        return (Some(true), how);
    }
    (None, None)
}

/// `claude auth status`: JSON with `loggedIn`, `email`, `subscriptionType`.
fn parse_claude_auth(text: &str) -> (Option<bool>, Option<String>) {
    let json = text
        .find('{')
        .and_then(|i| serde_json::from_str::<Value>(text[i..].trim()).ok());
    let Some(v) = json else {
        let lower = text.to_ascii_lowercase();
        return if lower.contains("not logged in") {
            (Some(false), None)
        } else {
            (None, None)
        };
    };
    let Some(logged_in) = v.get("loggedIn").and_then(Value::as_bool) else {
        return (None, None);
    };
    let str_of = |k: &str| {
        v.get(k)
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
    };
    let account = match (str_of("email"), str_of("subscriptionType")) {
        (Some(e), Some(p)) => Some(format!("{e}, {p}")),
        (Some(e), None) => Some(e.to_owned()),
        (None, p) => p.map(str::to_owned),
    };
    (Some(logged_in), account.filter(|_| logged_in))
}

/// Gemini CLI has no status command: its Google sign-in is a file, an API key is a variable.
fn gemini_sign_in(home: Option<&Path>, has_key: bool) -> (Option<bool>, Option<String>) {
    let dir = home.map(|h| h.join(".gemini"));
    let account = dir
        .as_ref()
        .and_then(|d| std::fs::read_to_string(d.join("google_accounts.json")).ok())
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("active").and_then(Value::as_str).map(str::to_owned))
        .filter(|a| !a.is_empty());
    let oauth = dir
        .as_ref()
        .is_some_and(|d| d.join("oauth_creds.json").is_file());
    if oauth || account.is_some() {
        return (Some(true), account);
    }
    if has_key {
        return (Some(true), Some("API key".into()));
    }
    (Some(false), None)
}

/// Payload of a JWT, read without checking the signature: only to show the plan name.
fn jwt_claims(token: &str) -> Option<Value> {
    use base64::Engine as _;
    let payload = token.split('.').nth(1)?;
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(payload.trim_end_matches('='))
        .ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn codex_plan_kind(name: &str) -> Option<AiCliPlanKind> {
    match name {
        "free" | "go" | "plus" | "pro" | "prolite" => Some(AiCliPlanKind::Personal),
        "team" | "business" | "enterprise" | "edu" | "education" | "k12" => {
            Some(AiCliPlanKind::Business)
        }
        _ => None,
    }
}

/// Plan and email of the account in Codex's `auth.json`. Tokens never leave this function.
fn parse_codex_auth(text: &str) -> (Option<AiCliPlan>, Option<String>) {
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        return (None, None);
    };
    let mode = v.get("auth_mode").and_then(Value::as_str).unwrap_or("");
    let has_key = v
        .get("OPENAI_API_KEY")
        .and_then(Value::as_str)
        .is_some_and(|k| !k.is_empty());
    let claims = v
        .pointer("/tokens/id_token")
        .and_then(Value::as_str)
        .and_then(jwt_claims);
    let Some(claims) = claims else {
        let plan = (mode == "apikey" || has_key).then(|| AiCliPlan {
            kind: Some(AiCliPlanKind::ApiKey),
            name: "API key".into(),
        });
        return (plan, None);
    };
    let email = claims
        .get("email")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let plan = claims
        .pointer("/https:~1~1api.openai.com~1auth/chatgpt_plan_type")
        .and_then(Value::as_str)
        .map(|name| AiCliPlan {
            kind: codex_plan_kind(name),
            name: name.to_owned(),
        });
    (plan, email)
}

/// The last `rate_limits` Codex wrote in a session log.
fn parse_codex_rate_limits(log: &str) -> Option<AiCliUsage> {
    let line = log.lines().rev().find(|l| l.contains("\"rate_limits\""))?;
    let ev: Value = serde_json::from_str(line).ok()?;
    let limits = ev.pointer("/payload/rate_limits")?;
    let windows: Vec<AiCliUsageWindow> = ["primary", "secondary"]
        .iter()
        .filter_map(|k| {
            let w = limits.get(*k)?;
            Some(AiCliUsageWindow {
                minutes: u32::try_from(w.get("window_minutes")?.as_u64()?).ok()?,
                used_percent: w.get("used_percent")?.as_f64()?,
                resets_at_ms: w.get("resets_at").and_then(Value::as_i64).map(|s| s * 1000),
            })
        })
        .collect();
    if windows.is_empty() {
        return None;
    }
    let reached = limits
        .get("rate_limit_reached_type")
        .is_some_and(|r| !r.is_null())
        || windows.iter().any(|w| w.used_percent >= 100.0);
    Some(AiCliUsage {
        checked_at_ms: ev
            .get("timestamp")
            .and_then(Value::as_str)
            .and_then(iso_to_ms),
        windows,
        limit_reached: reached,
    })
}

/// Newest session logs first: `sessions/YYYY/MM/DD/rollout-*.jsonl`.
fn newest_codex_logs(home: &Path, max: usize) -> Vec<PathBuf> {
    fn sorted_desc(dir: &Path, dirs: bool) -> Vec<PathBuf> {
        let mut items: Vec<PathBuf> = std::fs::read_dir(dir)
            .map(|r| {
                r.filter_map(Result::ok)
                    .map(|e| e.path())
                    .filter(|p| p.is_dir() == dirs)
                    .collect()
            })
            .unwrap_or_default();
        items.sort();
        items.reverse();
        items
    }
    let mut out = Vec::new();
    for year in sorted_desc(&home.join("sessions"), true) {
        for month in sorted_desc(&year, true) {
            for day in sorted_desc(&month, true) {
                let mut files: Vec<(std::time::SystemTime, PathBuf)> = sorted_desc(&day, false)
                    .into_iter()
                    .filter(|p| p.extension().is_some_and(|e| e == "jsonl"))
                    .map(|p| {
                        let t = std::fs::metadata(&p)
                            .and_then(|m| m.modified())
                            .unwrap_or(std::time::UNIX_EPOCH);
                        (t, p)
                    })
                    .collect();
                files.sort_by_key(|f| std::cmp::Reverse(f.0));
                out.extend(files.into_iter().map(|(_, p)| p));
                if out.len() >= max {
                    out.truncate(max);
                    return out;
                }
            }
        }
    }
    out
}

fn codex_usage(home: &Path) -> Option<AiCliUsage> {
    newest_codex_logs(home, 8)
        .iter()
        .filter_map(|p| std::fs::read_to_string(p).ok())
        .find_map(|t| parse_codex_rate_limits(&t))
}

fn claude_plan_kind(org_type: &str) -> Option<AiCliPlanKind> {
    match org_type {
        "claude_free" | "claude_pro" | "claude_max" => Some(AiCliPlanKind::Personal),
        "claude_team" | "claude_enterprise" => Some(AiCliPlanKind::Business),
        _ => None,
    }
}

/// Plan (`oauthAccount.organizationType`) and the usage Claude Code last fetched
/// (`cachedUsageUtilization`) from `~/.claude.json`.
fn parse_claude_state(text: &str) -> (Option<AiCliPlan>, Option<AiCliUsage>) {
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        return (None, None);
    };
    let account = v.get("oauthAccount");
    let plan = account
        .and_then(|a| a.get("organizationType"))
        .and_then(Value::as_str)
        .filter(|t| !t.is_empty())
        .map(|t| AiCliPlan {
            kind: claude_plan_kind(t),
            name: t.strip_prefix("claude_").unwrap_or(t).to_owned(),
        });
    let cached = v.get("cachedUsageUtilization");
    let same_account = match (
        cached
            .and_then(|c| c.get("accountUuid"))
            .and_then(Value::as_str),
        account
            .and_then(|a| a.get("accountUuid"))
            .and_then(Value::as_str),
    ) {
        (Some(a), Some(b)) => a == b,
        _ => true,
    };
    let usage = cached.filter(|_| same_account).and_then(|c| {
        let u = c.get("utilization")?;
        let windows: Vec<AiCliUsageWindow> = [("five_hour", 300), ("seven_day", 10080)]
            .iter()
            .filter_map(|(k, minutes)| {
                let w = u.get(*k)?;
                Some(AiCliUsageWindow {
                    minutes: *minutes,
                    used_percent: w.get("utilization")?.as_f64()?,
                    resets_at_ms: w
                        .get("resets_at")
                        .and_then(Value::as_str)
                        .and_then(iso_to_ms),
                })
            })
            .collect();
        if windows.is_empty() {
            return None;
        }
        let reached = windows.iter().any(|w| w.used_percent >= 100.0);
        Some(AiCliUsage {
            checked_at_ms: c.get("fetchedAtMs").and_then(Value::as_i64),
            windows,
            limit_reached: reached,
        })
    });
    (plan, usage)
}

/// `2026-11-29T20:59:59.603085+00:00` or `...Z` to Unix milliseconds.
fn iso_to_ms(s: &str) -> Option<i64> {
    let s = s.trim();
    let (date, rest) = s.split_once('T')?;
    let mut d = date.split('-').map(|x| x.parse::<i64>().ok());
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let time_end = rest.find(['Z', '+', '-']).unwrap_or(rest.len());
    let (time, zone) = rest.split_at(time_end);
    let mut t = time.split(':');
    let h = t.next()?.parse::<i64>().ok()?;
    let min = t.next()?.parse::<i64>().ok()?;
    let sec_f = t.next().unwrap_or("0").parse::<f64>().ok()?;
    let offset_min = match zone.chars().next() {
        Some(sign @ ('+' | '-')) => {
            let z = &zone[1..];
            let (zh, zm) = z
                .split_once(':')
                .unwrap_or((z.get(..2)?, z.get(2..).unwrap_or("0")));
            let v = zh.parse::<i64>().ok()? * 60 + zm.parse::<i64>().unwrap_or(0);
            if sign == '-' { -v } else { v }
        }
        _ => 0,
    };
    // Days from 1970-01-01 (Howard Hinnant's days_from_civil).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let secs = days * 86_400 + h * 3600 + min * 60 - offset_min * 60;
    #[allow(clippy::cast_possible_truncation)]
    Some(secs * 1000 + (sec_f * 1000.0).round() as i64)
}

fn codex_home(env: &ProbeEnv) -> Option<PathBuf> {
    std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .or_else(|| home_dir(env).map(|h| h.join(".codex")))
}

/// Models listed in Codex's own cache (`models_cache.json`), hidden ones left out.
fn parse_codex_models(text: &str) -> Vec<AiCliModel> {
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        return Vec::new();
    };
    v.get("models")
        .and_then(Value::as_array)
        .map(|models| {
            models
                .iter()
                .filter(|m| m.get("visibility").and_then(Value::as_str) != Some("hide"))
                .filter_map(|m| {
                    let id = m.get("slug").and_then(Value::as_str)?;
                    if !valid_model(id) {
                        return None;
                    }
                    let label = m.get("display_name").and_then(Value::as_str).unwrap_or(id);
                    let efforts: Vec<&str> = m
                        .get("supported_reasoning_levels")
                        .and_then(Value::as_array)
                        .map(|l| {
                            l.iter()
                                .filter_map(|e| e.get("effort").and_then(Value::as_str))
                                .collect()
                        })
                        .unwrap_or_default();
                    let default = m.get("default_reasoning_level").and_then(Value::as_str);
                    Some(AiCliModel::new(id, label, &efforts, default))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// A top-level `key = "value"` of a TOML file (before the first `[table]`).
fn toml_top_level(text: &str, key: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .take_while(|l| !l.starts_with('['))
        .find_map(|l| {
            let (k, v) = l.split_once('=')?;
            (k.trim() == key).then(|| v.trim().trim_matches('"').to_owned())
        })
        .filter(|v| !v.is_empty())
}

fn models_of(id: AiCliId, env: &ProbeEnv) -> (Vec<AiCliModel>, Option<String>) {
    match id {
        Id::Codex => {
            let dir = codex_home(env);
            let read = |f: &str| {
                dir.as_ref()
                    .and_then(|d| std::fs::read_to_string(d.join(f)).ok())
            };
            let models = read("models_cache.json")
                .map(|t| parse_codex_models(&t))
                .unwrap_or_default();
            let default = read("config.toml").and_then(|t| toml_top_level(&t, "model"));
            (models, default)
        }
        Id::Claude => {
            let models = vec![
                AiCliModel::new("fable", "Fable", &CLAUDE_EFFORTS, None),
                AiCliModel::new("opus", "Opus", &CLAUDE_EFFORTS, None),
                AiCliModel::new("sonnet", "Sonnet", &CLAUDE_EFFORTS, None),
                AiCliModel::new("haiku", "Haiku", &[], None),
            ];
            let default = home_dir(env)
                .and_then(|h| std::fs::read_to_string(h.join(".claude").join("settings.json")).ok())
                .and_then(|t| serde_json::from_str::<Value>(&t).ok())
                .and_then(|v| v.get("model").and_then(Value::as_str).map(str::to_owned))
                .filter(|m| !m.is_empty());
            (models, default)
        }
        Id::Gemini => (
            vec![
                AiCliModel::new("gemini-3-pro-preview", "Gemini 3 Pro", &[], None),
                AiCliModel::new("gemini-3-flash-preview", "Gemini 3 Flash", &[], None),
                AiCliModel::new("gemini-2.5-pro", "Gemini 2.5 Pro", &[], None),
                AiCliModel::new("gemini-2.5-flash", "Gemini 2.5 Flash", &[], None),
                AiCliModel::new("gemini-2.5-flash-lite", "Gemini 2.5 Flash Lite", &[], None),
            ],
            None,
        ),
    }
}

fn sign_in_of(id: AiCliId, path: &Path, env: &ProbeEnv) -> (Option<bool>, Option<String>) {
    let ask = |args: &[&str]| {
        let args: Vec<String> = args.iter().map(|a| (*a).to_owned()).collect();
        run(path, &args, None, None, AUTH_TIMEOUT, &|| false).ok()
    };
    match id {
        Id::Codex => ask(&["login", "status"]).map_or((None, None), |(code, out, err)| {
            parse_codex_login(code, &format!("{out}\n{err}"))
        }),
        Id::Claude => ask(&["auth", "status"]).map_or((None, None), |(_, out, err)| {
            parse_claude_auth(&format!("{out}\n{err}"))
        }),
        Id::Gemini => {
            let has_key = ["GEMINI_API_KEY", "GOOGLE_API_KEY"]
                .iter()
                .any(|k| std::env::var_os(k).is_some_and(|v| !v.is_empty()));
            gemini_sign_in(home_dir(env).as_deref(), has_key)
        }
    }
}

pub fn status(id: AiCliId, env: &ProbeEnv) -> AiCliStatus {
    let path = locate(id.program(), env);
    let version = path.as_deref().and_then(version_of);
    let (signed_in, account) = path
        .as_deref()
        .map_or((None, None), |p| sign_in_of(id, p, env));
    let (models, default_model) = models_of(id, env);
    let (plan, usage, account) = match id {
        Id::Codex => {
            let home = codex_home(env);
            let (plan, email) = home
                .as_ref()
                .and_then(|h| std::fs::read_to_string(h.join("auth.json")).ok())
                .map_or((None, None), |t| parse_codex_auth(&t));
            let usage = if signed_in == Some(true) {
                home.as_deref().and_then(codex_usage)
            } else {
                None
            };
            (plan, usage, email.or(account))
        }
        Id::Claude => {
            let (plan, usage) = home_dir(env)
                .and_then(|h| std::fs::read_to_string(h.join(".claude.json")).ok())
                .map_or((None, None), |t| parse_claude_state(&t));
            (plan, usage.filter(|_| signed_in == Some(true)), account)
        }
        Id::Gemini => (None, None, account),
    };
    let signed_in = signed_in.filter(|_| path.is_some());
    AiCliStatus {
        id,
        installed: path.is_some(),
        path: path.map(|p| p.display().to_string()),
        version,
        can_install: locate("npm", env).is_some(),
        install_command: format!("npm install -g {}", id.npm_package()),
        docs_url: id.docs_url().into(),
        signed_in,
        account,
        models,
        default_model,
        plan: plan.filter(|_| signed_in == Some(true)),
        usage,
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
fn args_for(id: AiCliId, model: &str, effort: &str, answer_file: &Path) -> Vec<String> {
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
    if !effort.is_empty() {
        match id {
            Id::Codex => {
                args.push("-c".into());
                args.push(format!("model_reasoning_effort=\"{effort}\""));
            }
            Id::Claude => {
                args.push("--effort".into());
                args.push(effort.into());
            }
            Id::Gemini => {}
        }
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
    effort: &str,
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
    if !effort
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-')
    {
        return Err(AiError::invalid("effort level is not valid"));
    }
    let model = model.to_owned();
    let effort = effort.to_owned();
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
        let args = args_for(id, &model, &effort, &answer.0);
        tracing::info!(cli = id.program(), model = %model, effort = %effort, bytes = prompt.len(), "ai cli request");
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
        let args = args_for(Id::Codex, "gpt-5-mini", "high", Path::new("/tmp/a.txt"));
        assert_eq!(args.first().map(String::as_str), Some("exec"));
        assert!(
            args.windows(2)
                .any(|w| w[0] == "--output-last-message" && w[1] == "/tmp/a.txt")
        );
        assert!(
            args.windows(2)
                .any(|w| w[0] == "-m" && w[1] == "gpt-5-mini")
        );
        assert!(
            args.windows(2)
                .any(|w| w[0] == "-c" && w[1] == "model_reasoning_effort=\"high\"")
        );
        assert_eq!(args.last().map(String::as_str), Some("-"));
    }

    #[test]
    fn empty_model_uses_the_tool_default() {
        let args = args_for(Id::Claude, "", "", Path::new("x"));
        assert!(!args.iter().any(|a| a == "--model" || a == "--effort"));
        let args = args_for(Id::Claude, "opus", "max", Path::new("x"));
        assert!(args.windows(2).any(|w| w[0] == "--effort" && w[1] == "max"));
        // Gemini CLI has no effort flag.
        let args = args_for(Id::Gemini, "", "high", Path::new("x"));
        assert!(!args.iter().any(|a| a.contains("high")));
    }

    #[test]
    fn reads_codex_login_status() {
        assert_eq!(
            parse_codex_login(Some(0), "Logged in using ChatGPT\n"),
            (Some(true), Some("ChatGPT".into()))
        );
        assert_eq!(
            parse_codex_login(Some(1), "Not logged in"),
            (Some(false), None)
        );
        assert_eq!(
            parse_codex_login(Some(2), "error: unknown command"),
            (None, None)
        );
    }

    #[test]
    fn reads_claude_auth_status() {
        let out = r#"{"loggedIn": true, "authMethod": "claude.ai", "email": "a@b.c", "subscriptionType": "team"}"#;
        assert_eq!(
            parse_claude_auth(out),
            (Some(true), Some("a@b.c, team".into()))
        );
        assert_eq!(
            parse_claude_auth(r#"{"loggedIn": false, "email": "a@b.c"}"#),
            (Some(false), None)
        );
        assert_eq!(
            parse_claude_auth("Not logged in. Run claude auth login"),
            (Some(false), None)
        );
        assert_eq!(parse_claude_auth("unknown command auth"), (None, None));
    }

    #[test]
    fn gemini_counts_a_google_sign_in_or_an_api_key() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(gemini_sign_in(Some(dir.path()), false), (Some(false), None));
        assert_eq!(gemini_sign_in(Some(dir.path()), true).0, Some(true));
        let g = dir.path().join(".gemini");
        std::fs::create_dir_all(&g).unwrap();
        std::fs::write(
            g.join("google_accounts.json"),
            r#"{"active":"me@x.y","old":[]}"#,
        )
        .unwrap();
        assert_eq!(
            gemini_sign_in(Some(dir.path()), false),
            (Some(true), Some("me@x.y".into()))
        );
    }

    #[test]
    fn codex_plan_comes_from_the_id_token_and_says_personal_or_business() {
        use base64::Engine as _;
        let enc = |v: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(v);
        let token = |plan: &str| {
            format!(
                "{}.{}.sig",
                enc("{}"),
                enc(&format!(
                    r#"{{"email":"a@b.c","https://api.openai.com/auth":{{"chatgpt_plan_type":"{plan}"}}}}"#
                ))
            )
        };
        let auth = |plan: &str| {
            format!(
                r#"{{"auth_mode":"chatgpt","tokens":{{"id_token":"{}"}}}}"#,
                token(plan)
            )
        };
        let (plan, email) = parse_codex_auth(&auth("team"));
        assert_eq!(plan.unwrap().kind, Some(AiCliPlanKind::Business));
        assert_eq!(email.as_deref(), Some("a@b.c"));
        assert_eq!(
            parse_codex_auth(&auth("plus")).0.unwrap().kind,
            Some(AiCliPlanKind::Personal)
        );
        let (plan, _) = parse_codex_auth(r#"{"auth_mode":"apikey","OPENAI_API_KEY":"sk-x"}"#);
        assert_eq!(plan.unwrap().kind, Some(AiCliPlanKind::ApiKey));
    }

    #[test]
    fn reads_codex_rate_limits_from_the_session_log() {
        let log = concat!(
            r#"{"timestamp":"2026-12-07T05:41:36.357Z","type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":2.0,"window_minutes":300,"resets_at":1796639831},"secondary":{"used_percent":47.0,"window_minutes":10080,"resets_at":1796916769},"rate_limit_reached_type":null}}}"#,
            "\n",
            r#"{"timestamp":"2026-12-07T05:41:40Z","type":"event_msg","payload":{"type":"agent_message"}}"#
        );
        let u = parse_codex_rate_limits(log).unwrap();
        assert_eq!(u.windows.len(), 2);
        assert_eq!(u.windows[1].minutes, 10080);
        assert!((u.windows[1].used_percent - 47.0).abs() < f64::EPSILON);
        assert_eq!(u.windows[0].resets_at_ms, Some(1_796_639_831_000));
        assert!(!u.limit_reached);
        assert_eq!(u.checked_at_ms, iso_to_ms("2026-12-07T05:41:36.357Z"));
        assert!(parse_codex_rate_limits("no limits here").is_none());
    }

    #[test]
    fn reads_claude_plan_and_cached_usage() {
        let text = r#"{"oauthAccount":{"accountUuid":"u1","organizationType":"claude_max"},
            "cachedUsageUtilization":{"fetchedAtMs":1000,"accountUuid":"u1","utilization":{
              "five_hour":{"utilization":0,"resets_at":null},
              "seven_day":{"utilization":100,"resets_at":"2026-11-29T20:59:59.603085+00:00"}}}}"#;
        let (plan, usage) = parse_claude_state(text);
        let plan = plan.unwrap();
        assert_eq!(
            (plan.kind, plan.name.as_str()),
            (Some(AiCliPlanKind::Personal), "max")
        );
        let usage = usage.unwrap();
        assert!(usage.limit_reached);
        assert_eq!(usage.checked_at_ms, Some(1000));
        // Usage cached for another account is not shown.
        let other = text.replace(
            r#""accountUuid":"u1","utilization""#,
            r#""accountUuid":"u2","utilization""#,
        );
        assert!(parse_claude_state(&other).1.is_none());
    }

    #[test]
    fn iso_dates_become_unix_milliseconds() {
        assert_eq!(iso_to_ms("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            iso_to_ms("2026-12-07T05:41:36.357Z"),
            Some(1_796_622_096_357)
        );
        assert_eq!(
            iso_to_ms("2026-12-07T12:41:36.357+07:00"),
            Some(1_796_622_096_357)
        );
        assert_eq!(iso_to_ms("not a date"), None);
    }

    #[test]
    fn reads_codex_models_cache() {
        let text = r#"{"models":[
            {"slug":"gpt-a","display_name":"GPT-A","visibility":"list","default_reasoning_level":"medium",
             "supported_reasoning_levels":[{"effort":"low"},{"effort":"medium"}]},
            {"slug":"hidden","visibility":"hide"}]}"#;
        assert_eq!(
            parse_codex_models(text),
            vec![AiCliModel::new(
                "gpt-a",
                "GPT-A",
                &["low", "medium"],
                Some("medium")
            )]
        );
        assert!(parse_codex_models("not json").is_empty());
        assert_eq!(
            toml_top_level("model = \"gpt-a\"\n[profiles.x]\nmodel = \"b\"", "model"),
            Some("gpt-a".into())
        );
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
