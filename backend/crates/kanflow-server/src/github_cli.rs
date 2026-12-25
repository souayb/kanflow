//! Local-only GitHub CLI transport. Never export the user's credentials.
use anyhow::{ensure, Result};
use serde::Deserialize;
use serde_json::Value;
use std::{process::Stdio, time::Duration};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

#[derive(Deserialize)]
pub struct Account {
    pub id: i64,
    pub login: String,
}

pub async fn account() -> Result<Account> {
    Ok(serde_json::from_value(run("GET", "user", None).await?)?)
}

/// Only called with paths constructed by the connector. Never execute a shell.
pub async fn request(
    account_id: i64,
    method: &str,
    path: &str,
    payload: Option<&Value>,
) -> Result<Value> {
    ensure!(
        account().await?.id == account_id,
        "GitHub CLI account changed"
    );
    ensure!(
        path.starts_with("repos/") || path.starts_with("user/repos?") || path == "graphql",
        "unsupported GitHub endpoint"
    );
    run(method, path, payload).await
}

async fn run(method: &str, path: &str, payload: Option<&Value>) -> Result<Value> {
    let mut cmd = Command::new("gh");
    cmd.args(["api", "--hostname", "github.com", "--method", method, path])
        .env_remove("GH_TOKEN")
        .env_remove("GITHUB_TOKEN")
        .env_remove("GH_DEBUG")
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .kill_on_drop(true)
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    if payload.is_some() {
        cmd.args(["--input", "-"]).stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    let output = timeout(Duration::from_secs(30), async {
        let mut child = cmd.spawn()?;
        if let (Some(mut input), Some(body)) = (child.stdin.take(), payload) {
            input.write_all(&serde_json::to_vec(body)?).await?;
        }
        child.wait_with_output().await
    })
    .await??;
    ensure!(output.status.success(), "GitHub CLI request failed");
    Ok(serde_json::from_slice(&output.stdout)?)
}
