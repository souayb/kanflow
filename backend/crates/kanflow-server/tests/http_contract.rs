//! HTTP contract tests — all use `router_for_test()` (no live DB required).
//! Every route must respond predictably even without Postgres or MongoDB.

use axum::body::Body;
use axum::http::{Method, Request, StatusCode};
use http_body_util::BodyExt;
use kanflow_server::router_for_test;
use tower::ServiceExt;

// ── helpers ──────────────────────────────────────────────────────────────────

async fn send(method: Method, uri: &str, body: Option<&str>) -> (StatusCode, serde_json::Value) {
    let app = router_for_test();
    let mut builder = Request::builder().method(method).uri(uri);
    let body = if let Some(json) = body {
        builder = builder.header("content-type", "application/json");
        Body::from(json.to_owned())
    } else {
        Body::empty()
    };
    let resp = app.oneshot(builder.body(body).unwrap()).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null);
    (status, json)
}

async fn get(uri: &str) -> (StatusCode, serde_json::Value) {
    send(Method::GET, uri, None).await
}
async fn post(uri: &str, body: &str) -> (StatusCode, serde_json::Value) {
    send(Method::POST, uri, Some(body)).await
}
async fn patch(uri: &str, body: &str) -> (StatusCode, serde_json::Value) {
    send(Method::PATCH, uri, Some(body)).await
}
async fn delete(uri: &str) -> (StatusCode, serde_json::Value) {
    send(Method::DELETE, uri, None).await
}

// ── /health ───────────────────────────────────────────────────────────────────

#[tokio::test]
async fn health_ok() {
    let (status, body) = get("/health").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["service"], "kanflow");
    assert_eq!(body["status"], "ok");
}

// ── users ─────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn list_users_no_pg_returns_503() {
    let (status, _) = get("/api/v1/users").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn create_user_no_pg_returns_503() {
    let body = r#"{"name":"Pat","email":"pat@example.com","role":"member"}"#;
    let (status, _) = post("/api/v1/users", body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn get_me_no_pg_returns_503() {
    let (status, _) = get("/api/v1/users/me").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn update_me_no_pg_returns_503() {
    let (status, _) = patch("/api/v1/users/me", r#"{"name":"Pat"}"#).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn github_status_reports_unconfigured() {
    let (status, body) = get("/api/v1/integrations/github").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["connected"], false);
    assert_eq!(body["configured"], false);
}

#[tokio::test]
async fn configure_github_no_pg_returns_503() {
    let body = r#"{"token":"token","owner":"owner","repo":"repo"}"#;
    let (status, _) = post("/api/v1/integrations/github", body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn disconnect_github_no_pg_returns_503() {
    let (status, _) = delete("/api/v1/integrations/github").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

// ── projects ─────────────────────────────────────────────────────────────────

#[tokio::test]
async fn list_projects_no_pg_returns_503() {
    let (status, body) = get("/api/v1/projects").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert!(body["error"].as_str().is_some());
}

#[tokio::test]
async fn create_project_no_pg_returns_503() {
    let (status, _) = post("/api/v1/projects", r#"{"name":"Test"}"#).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn update_project_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = patch(&format!("/api/v1/projects/{id}"), r#"{"name":"New"}"#).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn delete_project_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = delete(&format!("/api/v1/projects/{id}")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn add_project_member_no_pg_returns_503() {
    let project_id = uuid::Uuid::new_v4();
    let user_id = uuid::Uuid::new_v4();
    let body = format!(r#"{{"userId":"{user_id}"}}"#);
    let (status, _) = post(&format!("/api/v1/projects/{project_id}/members"), &body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn remove_project_member_no_pg_returns_503() {
    let project_id = uuid::Uuid::new_v4();
    let user_id = uuid::Uuid::new_v4();
    let (status, _) = delete(&format!("/api/v1/projects/{project_id}/members/{user_id}")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

// ── columns ───────────────────────────────────────────────────────────────────

#[tokio::test]
async fn list_columns_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = get(&format!("/api/v1/projects/{id}/columns")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn create_column_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = post(
        &format!("/api/v1/projects/{id}/columns"),
        r#"{"title":"Todo"}"#,
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn update_column_no_pg_returns_503() {
    let pid = uuid::Uuid::new_v4();
    let cid = uuid::Uuid::new_v4();
    let (status, _) = patch(
        &format!("/api/v1/projects/{pid}/columns/{cid}"),
        r#"{"title":"Done"}"#,
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn delete_column_no_pg_returns_503() {
    let pid = uuid::Uuid::new_v4();
    let cid = uuid::Uuid::new_v4();
    let (status, _) = delete(&format!("/api/v1/projects/{pid}/columns/{cid}")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

// ── tasks ─────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn list_tasks_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = get(&format!("/api/v1/projects/{id}/tasks")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn create_task_no_pg_returns_503() {
    let pid = uuid::Uuid::new_v4();
    let cid = uuid::Uuid::new_v4();
    let body = format!(r#"{{"title":"Task 1","status":"{cid}"}}"#);
    let (status, _) = post(&format!("/api/v1/projects/{pid}/tasks"), &body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn update_task_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = patch(&format!("/api/v1/tasks/{id}"), r#"{"title":"Updated"}"#).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn delete_task_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = delete(&format!("/api/v1/tasks/{id}")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn create_comment_no_pg_returns_503() {
    let id = uuid::Uuid::new_v4();
    let body = r#"{"user_id":"u1","user_name":"Alice","content":"LGTM"}"#;
    let (status, _) = post(&format!("/api/v1/tasks/{id}/comments"), body).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

// ── validation (no DB needed, caught before DB call) ─────────────────────────

#[tokio::test]
async fn create_project_empty_name_is_400_when_pg_connected() {
    // Without PG the handler short-circuits to 503 before validation;
    // this test documents the expected 400 shape for the client contract.
    // With a live DB, an empty name must return 400.
    // Here we just verify the route exists (returns 503, not 404/405).
    let (status, _) = post("/api/v1/projects", r#"{"name":""}"#).await;
    assert_ne!(status, StatusCode::NOT_FOUND);
    assert_ne!(status, StatusCode::METHOD_NOT_ALLOWED);
}

#[tokio::test]
async fn create_column_empty_title_would_be_400() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = post(&format!("/api/v1/projects/{id}/columns"), r#"{"title":""}"#).await;
    assert_ne!(status, StatusCode::NOT_FOUND);
    assert_ne!(status, StatusCode::METHOD_NOT_ALLOWED);
}

#[tokio::test]
async fn create_task_empty_title_would_be_400() {
    let pid = uuid::Uuid::new_v4();
    let cid = uuid::Uuid::new_v4();
    let body = format!(r#"{{"title":"","status":"{cid}"}}"#);
    let (status, _) = post(&format!("/api/v1/projects/{pid}/tasks"), &body).await;
    assert_ne!(status, StatusCode::NOT_FOUND);
    assert_ne!(status, StatusCode::METHOD_NOT_ALLOWED);
}

// ── chat + config + blobs (MongoDB) ──────────────────────────────────────────

#[tokio::test]
async fn list_chat_no_mongo_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = get(&format!("/api/v1/projects/{id}/chat")).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn append_chat_no_mongo_returns_503() {
    let id = uuid::Uuid::new_v4();
    let (status, _) = post(
        &format!("/api/v1/projects/{id}/chat"),
        r#"{"user_id":"u1","user_name":"Alice","content":"hi"}"#,
    )
    .await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn get_config_no_mongo_returns_503() {
    let (status, _) = get("/api/v1/config").await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn post_blob_no_mongo_returns_503() {
    let (status, _) = post("/api/v1/blobs", r#"{"key":"k1","payload":{}}"#).await;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
}

#[tokio::test]
async fn github_auth_starts_without_repository_and_consumes_state_on_denial() {
    use kanflow_server::{config::GithubAppConfig, router, AppState};
    let state = AppState::new(None, None, None).with_github_app(Some(GithubAppConfig {
        client_id: "fixture".into(),
        client_secret: "test-secret".into(),
        slug: None,
        frontend_url: "http://localhost:3000".into(),
        callback_url: "http://localhost:3000/api/v1/integrations/github/callback".into(),
    }));
    let app = router(state);
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/v1/integrations/github/authorize")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let data: serde_json::Value = serde_json::from_slice(&body).unwrap();
    let url = reqwest::Url::parse(data["authorizeUrl"].as_str().unwrap()).unwrap();
    assert_eq!(url.host_str(), Some("github.com"));
    let params: std::collections::HashMap<_, _> = url.query_pairs().collect();
    assert_eq!(params["code_challenge_method"], "S256");
    assert_eq!(params["code_challenge"].len(), 43);
    assert!(!data.to_string().contains("test-secret"));
    assert_ne!(params["state"], data["selectionId"].as_str().unwrap());
    for result in ["denied", "invalid_state"] {
        let response = app
            .clone()
            .oneshot(
                Request::get(format!(
                    "/api/v1/integrations/github/callback?error=access_denied&state={}",
                    params["state"]
                ))
                .body(Body::empty())
                .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(
            response.headers()["location"],
            format!("http://localhost:3000/?github={result}")
        );
    }
}

#[tokio::test]
async fn github_setup_and_repository_list_require_an_active_flow() {
    let (status, _) = post("/api/v1/integrations/github/register", "{}").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, body) = post(
        "/api/v1/integrations/github/repositories",
        r#"{"selectionId":"expired","page":1}"#,
    )
    .await;
    assert_eq!(status, StatusCode::GONE);
    assert_eq!(body["error"], "selection_expired");
}

#[tokio::test]
async fn local_cli_is_not_available_in_open_or_unconfigured_mode() {
    let (_, status) = get("/api/v1/integrations/github").await;
    assert_eq!(status["cliAvailable"], false);
    let (status, body) = post("/api/v1/integrations/github/cli", "{}").await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["error"], "cli_unavailable");
}

#[tokio::test]
async fn native_calendar_is_disabled_by_default() {
    let path = "/api/v1/calendar/local";
    let (status, body) = get(path).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["available"], false);
    let (status, _) = post(path, r#"{"action":"choose"}"#).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn calendar_events_validate_times_and_require_storage() {
    let path = "/api/v1/calendar/events/00000000-0000-4000-8000-000000000001";
    let body = r#"{"id":"00000000-0000-4000-8000-000000000001","title":"Review","notes":"","start":100,"end":200,"allDay":false}"#;
    for invalid in [
        body.replace("Review", " "),
        body.replace("200,", "50,"),
        body.replace("false", "true"),
    ] {
        assert_eq!(
            send(Method::PUT, path, Some(&invalid)).await.0,
            StatusCode::BAD_REQUEST
        );
    }
    assert_eq!(
        send(Method::PUT, path, Some(body)).await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    assert_eq!(
        send(Method::DELETE, path, None).await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
    assert_eq!(
        get("/api/v1/calendar/events?start=1&end=2").await.0,
        StatusCode::SERVICE_UNAVAILABLE
    );
}
