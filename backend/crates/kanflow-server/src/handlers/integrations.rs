//! Instance-wide GitHub integration and short-lived user authorization.

use crate::auth::KanflowAuth;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Redirect};
use axum::{Extension, Json};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use uuid::Uuid;

use crate::config::{GithubConfig, GithubCredential};
use crate::github::GithubClient;
use crate::state::{AppState, GithubSelection, PendingGithubAuth};

// ── GET /api/v1/integrations/github ──────────────────────────────────────────

/// Return connector capabilities and repository health without exposing credentials.
pub async fn github_status(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
) -> impl IntoResponse {
    let auth_method = if let Some(pool) = &state.pg {
        sqlx::query_scalar::<_, String>("SELECT auth_method FROM github_integration WHERE id = 1")
            .fetch_optional(pool)
            .await
            .ok()
            .flatten()
    } else {
        None
    };
    let app = state.github_app();
    let mut status = json!({
        "connected": false,
        "configured": false,
        "restricted": state.github_restricted(&user),
        "appAvailable": app.is_some(),
        "cliAvailable": user.cli_allowed && state.pg.is_some(),
        "setupAvailable": super::github_setup::allowed(&state, &user),
        "appSlug": app.and_then(|config| config.slug.clone()),
    });
    if let Some(gh) = state.github_client(&user) {
        status["configured"] = json!(true);
        status["owner"] = json!(gh.owner());
        status["repo"] = json!(gh.repo());
        status["authMethod"] = json!(auth_method.as_deref().unwrap_or("pat"));
        match gh.default_branch().await {
            Ok(branch) => {
                status["connected"] = json!(true);
                status["defaultBranch"] = json!(branch);
            }
            Err(error) => {
                tracing::warn!("GitHub connection check failed: {error:#}");
                status["error"] = json!("connection_failed");
            }
        }
    }
    Json(status)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigureGithubBody {
    pub token: Option<String>,
    pub selection_id: Option<String>,
    pub owner: String,
    pub repo: String,
    pub project_number: Option<i64>,
    #[serde(default)]
    pub owner_is_org: bool,
}

/// Validate and persist an instance-wide GitHub connection.
///
/// The access token is accepted only over the authenticated API and is never
/// included in a response. Environment configuration remains supported and
/// takes effect again if the database-backed connection is removed/restarted.
pub async fn configure_github(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    Json(body): Json<ConfigureGithubBody>,
) -> impl IntoResponse {
    if state.github_restricted(&user) {
        return failure(StatusCode::FORBIDDEN, "cli_unavailable");
    }
    let Some(pool) = &state.pg else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "postgres_disabled" })),
        )
            .into_response();
    };

    let owner = body.owner.trim();
    let repo = body.repo.trim();
    if !valid_name(owner) || !valid_name(repo) || body.project_number.is_some_and(|n| n < 1) {
        return failure(StatusCode::BAD_REQUEST, "invalid_repository");
    }

    let (credential, refresh, method) = match (body.selection_id.as_deref(), body.token) {
        (Some(id), None) => {
            let Some(selection) = state.selection(id, &user.sub, false) else {
                return failure(StatusCode::GONE, "selection_expired");
            };
            let method = match &selection.credential {
                GithubCredential::Cli { subject, .. }
                    if user.cli_allowed && subject == &user.sub =>
                {
                    "github_cli"
                }
                GithubCredential::Cli { .. } => {
                    return failure(StatusCode::FORBIDDEN, "cli_unavailable")
                }
                GithubCredential::Token(_) => "github_app",
            };
            (selection.credential, selection.refresh_token, method)
        }
        (None, Some(token)) if !token.trim().is_empty() => (
            GithubCredential::Token(token.trim().to_owned()),
            None,
            "pat",
        ),
        _ => return failure(StatusCode::BAD_REQUEST, "credentials_required"),
    };

    let (token, account, subject) = match &credential {
        GithubCredential::Token(token) => (Some(token), None, None),
        GithubCredential::Cli { account, subject } => (None, Some(account), Some(subject)),
    };
    let config = GithubConfig {
        credential: credential.clone(),
        owner: owner.to_owned(),
        repo: repo.to_owned(),
        project_number: body.project_number,
        owner_is_org: body.owner_is_org,
    };
    let client = GithubClient::new(config);
    let default_branch = match client.default_branch().await {
        Ok(branch) => branch,
        Err(error) => {
            tracing::warn!("GitHub setup validation failed: {error:#}");
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "github_connection_failed" })),
            )
                .into_response();
        }
    };

    if let Some(id) = body.selection_id {
        if state.selection(&id, &user.sub, true).is_none() {
            return failure(StatusCode::GONE, "selection_expired");
        }
    }

    if let Err(_error) = sqlx::query(
        r#"INSERT INTO github_integration
           (id, access_token, owner, repo, project_number, owner_is_org, auth_method, refresh_token, cli_account, cli_subject, updated_at)
           VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, now())
           ON CONFLICT (id) DO UPDATE SET
             access_token = EXCLUDED.access_token,
             owner = EXCLUDED.owner,
             repo = EXCLUDED.repo,
             project_number = EXCLUDED.project_number,
             owner_is_org = EXCLUDED.owner_is_org,
             auth_method = EXCLUDED.auth_method,
             refresh_token = EXCLUDED.refresh_token,
             cli_account = EXCLUDED.cli_account,
             cli_subject = EXCLUDED.cli_subject,
             updated_at = now()"#,
    )
    .bind(token)
    .bind(owner)
    .bind(repo)
    .bind(body.project_number)
    .bind(body.owner_is_org)
    .bind(method)
    .bind(refresh)
    .bind(account)
    .bind(subject)
    .execute(pool)
    .await
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": "save_failed" })),
        )
            .into_response();
    }

    state.set_github(Some(client));
    Json(json!({
        "connected": true,
        "configured": true,
        "owner": owner,
        "repo": repo,
        "defaultBranch": default_branch,
        "authMethod": method,
        "appAvailable": state.github_app().is_some(),
    }))
    .into_response()
}

fn valid_name(name: &str) -> bool {
    !matches!(name, "" | "." | "..")
        && name
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}

pub(super) fn failure(status: StatusCode, error: &str) -> axum::response::Response {
    (status, Json(json!({ "error": error }))).into_response()
}

pub async fn start_github_cli(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
) -> impl IntoResponse {
    if !user.cli_allowed || state.pg.is_none() {
        return failure(StatusCode::FORBIDDEN, "cli_unavailable");
    }
    let Ok(account) = crate::github_cli::account().await else {
        return failure(StatusCode::BAD_GATEWAY, "cli_login_required");
    };
    let id = Uuid::new_v4().to_string();
    state.store_selection(
        id.clone(),
        GithubSelection {
            subject: user.sub.clone(),
            credential: GithubCredential::Cli {
                account: account.id,
                subject: user.sub,
            },
            refresh_token: None,
            created_at: Instant::now(),
        },
    );
    Json(json!({ "selectionId": id, "login": account.login })).into_response()
}

pub async fn start_github_auth(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
) -> impl IntoResponse {
    let Some(app) = state.github_app() else {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "github_app_not_configured");
    };
    let oauth_state = Uuid::new_v4().to_string();
    let selection_id = Uuid::new_v4().to_string();
    let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    state.store_pending_github_auth(
        oauth_state.clone(),
        PendingGithubAuth {
            subject: user.sub,
            selection_id: selection_id.clone(),
            verifier,
            created_at: Instant::now(),
        },
    );
    let mut authorize_url =
        reqwest::Url::parse("https://github.com/login/oauth/authorize").expect("valid GitHub URL");
    authorize_url
        .query_pairs_mut()
        .append_pair("client_id", &app.client_id)
        .append_pair("redirect_uri", &app.callback_url)
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &oauth_state);

    Json(json!({ "authorizeUrl": authorize_url.as_str(), "selectionId": selection_id }))
        .into_response()
}

#[derive(Deserialize)]
pub struct GithubCallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

#[derive(Deserialize)]
struct GithubTokenResponse {
    access_token: Option<String>,
    refresh_token: Option<String>,
    error: Option<String>,
}

pub(super) fn callback_redirect(frontend_url: &str, result: &str) -> Redirect {
    let mut url = reqwest::Url::parse(frontend_url)
        .unwrap_or_else(|_| reqwest::Url::parse("http://localhost:3000").expect("valid fallback"));
    url.query_pairs_mut().append_pair("github", result);
    Redirect::temporary(url.as_str())
}

pub async fn github_auth_callback(
    State(state): State<AppState>,
    Query(query): Query<GithubCallbackQuery>,
) -> impl IntoResponse {
    let Some(app) = state.github_app() else {
        return callback_redirect("http://localhost:3000", "not_configured");
    };
    let Some(pending) = query
        .state
        .and_then(|id| state.take_pending_github_auth(&id))
    else {
        return callback_redirect(&app.frontend_url, "invalid_state");
    };
    if query.error.is_some() {
        return callback_redirect(&app.frontend_url, "denied");
    }
    let Some(code) = query.code else {
        return callback_redirect(&app.frontend_url, "invalid_callback");
    };

    let token_response = reqwest::Client::new()
        .post("https://github.com/login/oauth/access_token")
        .timeout(Duration::from_secs(20))
        .header(reqwest::header::ACCEPT, "application/json")
        .json(&json!({
            "client_id": app.client_id,
            "client_secret": app.client_secret,
            "code": code,
            "code_verifier": pending.verifier,
            "redirect_uri": app.callback_url,
        }))
        .send()
        .await;
    let token_response = match token_response {
        Ok(response) => match response.json::<GithubTokenResponse>().await {
            Ok(token) => token,
            Err(error) => {
                tracing::warn!("Could not decode GitHub token response: {error:#}");
                return callback_redirect(&app.frontend_url, "token_exchange_failed");
            }
        },
        Err(error) => {
            tracing::warn!("GitHub token exchange failed: {error:#}");
            return callback_redirect(&app.frontend_url, "token_exchange_failed");
        }
    };
    if token_response.error.is_some() {
        return callback_redirect(&app.frontend_url, "token_exchange_failed");
    }
    let Some(access_token) = token_response.access_token else {
        return callback_redirect(&app.frontend_url, "token_exchange_failed");
    };

    state.store_selection(
        pending.selection_id,
        GithubSelection {
            subject: pending.subject,
            credential: GithubCredential::Token(access_token),
            refresh_token: token_response.refresh_token,
            created_at: Instant::now(),
        },
    );
    callback_redirect(&app.frontend_url, "choose")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryPage {
    selection_id: String,
    page: u32,
}

#[derive(Deserialize)]
struct Owner {
    login: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct Repository {
    owner: Owner,
    name: String,
    private: bool,
    archived: bool,
}

pub async fn github_repositories(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    Json(body): Json<RepositoryPage>,
) -> impl IntoResponse {
    let Some(selection) = state.selection(&body.selection_id, &user.sub, false) else {
        return failure(StatusCode::GONE, "selection_expired");
    };
    let page = body.page.max(1);
    let path = format!("user/repos?per_page=100&page={page}&sort=updated");
    let (repos, more) = match selection.credential {
        GithubCredential::Cli { account, .. } if user.cli_allowed => {
            let Ok(value) = crate::github_cli::request(account, "GET", &path, None).await else {
                return failure(StatusCode::BAD_GATEWAY, "cli_login_required");
            };
            let Ok(repos) = serde_json::from_value::<Vec<Repository>>(value) else {
                return failure(StatusCode::BAD_GATEWAY, "repository_list_failed");
            };
            let more = repos.len() == 100;
            (repos, more)
        }
        GithubCredential::Cli { .. } => return failure(StatusCode::FORBIDDEN, "cli_unavailable"),
        GithubCredential::Token(token) => {
            let result = reqwest::Client::new()
                .get(format!("https://api.github.com/{path}"))
                .bearer_auth(token)
                .header(reqwest::header::USER_AGENT, "kanflow")
                .timeout(Duration::from_secs(20))
                .send()
                .await
                .and_then(reqwest::Response::error_for_status);
            let Ok(response) = result else {
                return failure(StatusCode::BAD_GATEWAY, "repository_list_failed");
            };
            let more = response
                .headers()
                .get(reqwest::header::LINK)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|s| s.contains("rel=\"next\""));
            let Ok(repos) = response.json::<Vec<Repository>>().await else {
                return failure(StatusCode::BAD_GATEWAY, "repository_list_failed");
            };
            (repos, more)
        }
    };
    let repositories: Vec<_> = repos
        .into_iter()
        .filter(|r| !r.archived)
        .map(|r| {
            json!({
                "owner": r.owner.login, "repo": r.name, "private": r.private,
                "ownerIsOrg": r.owner.kind == "Organization",
            })
        })
        .collect();
    (
        [(axum::http::header::CACHE_CONTROL, "no-store")],
        Json(json!({"repositories": repositories, "more": more})),
    )
        .into_response()
}

pub async fn disconnect_github(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
) -> impl IntoResponse {
    if state.github_restricted(&user) {
        return failure(StatusCode::FORBIDDEN, "cli_unavailable");
    }
    let Some(pool) = &state.pg else {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": "postgres_disabled" })),
        )
            .into_response();
    };
    let stored = sqlx::query_as::<_, (Option<String>, String)>(
        "SELECT access_token, auth_method FROM github_integration WHERE id = 1",
    )
    .fetch_optional(pool)
    .await;
    let stored = match stored {
        Ok(value) => value,
        Err(error) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(json!({ "error": error.to_string() })),
            )
                .into_response()
        }
    };
    if let Some((Some(access_token), auth_method)) = stored {
        if auth_method == "github_app" {
            let Some(app) = state.github_app() else {
                return (
                    StatusCode::SERVICE_UNAVAILABLE,
                    Json(json!({ "error": "github_app_not_configured" })),
                )
                    .into_response();
            };
            let revoke_url = format!(
                "https://api.github.com/applications/{}/token",
                app.client_id
            );
            let response = reqwest::Client::new()
                .delete(revoke_url)
                .basic_auth(&app.client_id, Some(&app.client_secret))
                .header(reqwest::header::USER_AGENT, "kanflow")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .json(&json!({ "access_token": access_token }))
                .send()
                .await;
            match response {
                Ok(response)
                    if response.status().is_success()
                        || response.status() == reqwest::StatusCode::NOT_FOUND => {}
                Ok(response) => {
                    tracing::warn!(status = %response.status(), "GitHub token revocation failed");
                    return (
                        StatusCode::BAD_GATEWAY,
                        Json(json!({ "error": "github_revocation_failed" })),
                    )
                        .into_response();
                }
                Err(error) => {
                    tracing::warn!("GitHub token revocation failed: {error:#}");
                    return (
                        StatusCode::BAD_GATEWAY,
                        Json(json!({ "error": "github_revocation_failed" })),
                    )
                        .into_response();
                }
            }
        }
    }
    if let Err(error) = sqlx::query("DELETE FROM github_integration WHERE id = 1")
        .execute(pool)
        .await
    {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": error.to_string() })),
        )
            .into_response();
    }
    state.set_github(None);
    StatusCode::NO_CONTENT.into_response()
}
