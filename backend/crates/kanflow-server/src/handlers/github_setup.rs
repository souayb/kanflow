//! Optional administrator onboarding via GitHub's App Manifest flow.
use super::integrations::{callback_redirect, failure};
use crate::{auth::KanflowAuth, config::GithubAppConfig, state::AppState};
use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    Extension, Json,
};
use serde::Deserialize;
use serde_json::json;
use std::time::{Duration, Instant};
use uuid::Uuid;

pub(super) fn allowed(state: &AppState, user: &KanflowAuth) -> bool {
    state.pg.is_some()
        && state.auth.is_some()
        && state.github_app().is_none()
        && state.registration.as_ref().is_some_and(|setup| {
            user.is_admin()
                || setup
                    .operator
                    .as_deref()
                    .is_some_and(|email| Some(email) == user.email.as_deref())
        })
}

pub async fn start(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
) -> impl IntoResponse {
    if !allowed(&state, &user) {
        return failure(StatusCode::FORBIDDEN, "setup_unavailable");
    }
    let setup = state.registration.as_ref().unwrap();
    let nonce = Uuid::new_v4().to_string();
    let Ok(mut pending) = setup.pending.lock() else {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "setup_unavailable");
    };
    *pending = Some((nonce.clone(), Instant::now()));
    Json(json!({
        "state": nonce,
        "manifest": registration_manifest(&setup.frontend, &setup.callback),
    }))
    .into_response()
}

fn registration_manifest(frontend: &str, callback: &str) -> serde_json::Value {
    // GitHub requires hook_attributes.url whenever the block is present,
    // even with active=false. Kanflow does not receive webhooks.
    json!({
        "url": frontend,
        "redirect_url": format!("{callback}/register"),
        "callback_urls": [callback],
        "public": false,
        "default_permissions": {"contents": "write", "issues": "write", "pull_requests": "write"}
    })
}

#[derive(Deserialize)]
pub struct RegistrationQuery {
    state: Option<String>,
    code: Option<String>,
}

#[derive(Deserialize)]
struct Credentials {
    client_id: String,
    client_secret: String,
    slug: String,
}

pub async fn finish(
    State(state): State<AppState>,
    Query(query): Query<RegistrationQuery>,
) -> impl IntoResponse {
    let (Some(setup), Some(pool)) = (&state.registration, &state.pg) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let failed = || callback_redirect(&setup.frontend, "setup_failed").into_response();
    let Some(code) = query.code.filter(|s| {
        !s.is_empty()
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_".contains(&c))
    }) else {
        return failed();
    };
    {
        let Ok(mut pending) = setup.pending.lock() else {
            return failed();
        };
        if state.github_app().is_some()
            || !pending.as_ref().is_some_and(|(id, start)| {
                Some(id) == query.state.as_ref() && start.elapsed() < Duration::from_secs(600)
            })
        {
            return failed();
        }
        pending.take();
    }
    let Ok(response) = reqwest::Client::new()
        .post(format!(
            "https://api.github.com/app-manifests/{code}/conversions"
        ))
        .header(reqwest::header::USER_AGENT, "kanflow")
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
    else {
        return failed();
    };
    // Only keep the OAuth client credentials. Ignore the private key and webhook secret.
    let Ok(app) = response.json::<Credentials>().await else {
        return failed();
    };
    if sqlx::query("INSERT INTO github_app_registration (id, client_id, client_secret, slug) VALUES (1,$1,$2,$3)")
        .bind(&app.client_id).bind(&app.client_secret).bind(&app.slug).execute(pool).await.is_err() {
        return failed();
    }
    state.set_github_app(GithubAppConfig {
        client_id: app.client_id,
        client_secret: app.client_secret,
        callback_url: setup.callback.clone(),
        frontend_url: setup.frontend.clone(),
        slug: Some(app.slug),
    });
    callback_redirect(&setup.frontend, "registered").into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registration_uses_a_homepage_and_callbacks_without_a_webhook() {
        let home = "http://localhost:5188";
        let callback = "http://127.0.0.1:8083/api/v1/integrations/github/callback";
        let manifest = registration_manifest(home, callback);
        assert_eq!(manifest["url"], home);
        assert_eq!(manifest["callback_urls"], json!([callback]));
        assert_eq!(manifest["redirect_url"], format!("{callback}/register"));
        assert!(manifest.get("hook_attributes").is_none());
    }
}
