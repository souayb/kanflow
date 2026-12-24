//! Optional native calendar reader, limited to a local origin and an authenticated operator.
use crate::{auth::KanflowAuth, local_access::LocalAccess, state::AppState};
use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Extension, Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::PgPool;
use std::{env, path::PathBuf, time::Duration};
use tokio::{process::Command, sync::Semaphore, time::timeout};
use uuid::Uuid;

pub struct LocalCalendar {
    access: LocalAccess,
    helper: PathBuf,
    chooser: Semaphore,
    pool: PgPool,
}

impl LocalCalendar {
    pub fn from_env(host: &str, pool: PgPool) -> Option<Self> {
        let helper = PathBuf::from(env::var_os("KANFLOW_CALENDAR_HELPER")?);
        if !cfg!(target_os = "macos") || !helper.is_absolute() || !helper.is_file() {
            return None;
        }
        let access = LocalAccess::new(
            host,
            env::var("KANFLOW_CALENDAR_EMAIL").ok()?,
            &env::var("FRONTEND_PUBLIC_URL").ok()?,
        )?;
        Some(Self {
            access,
            helper,
            chooser: Semaphore::new(1),
            pool,
        })
    }

    fn allowed(&self, user: &KanflowAuth, headers: &HeaderMap) -> bool {
        self.access.allows(
            user.email.as_deref(),
            headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()),
        )
    }

    async fn invoke(&self, args: &[&str], seconds: u64) -> Result<Value, &'static str> {
        let output = timeout(
            Duration::from_secs(seconds),
            Command::new(&self.helper)
                .args(args)
                .kill_on_drop(true)
                .output(),
        )
        .await
        .map_err(|_| "timeout")?
        .map_err(|_| "unavailable")?;
        match output.status.code() {
            Some(0) => serde_json::from_slice(&output.stdout).map_err(|_| "invalid_response"),
            Some(2) => Err("permission_denied"),
            Some(3) => Err("no_calendars"),
            Some(4) => Err("canceled"),
            _ => Err("unavailable"),
        }
    }

    async fn handle(&self, user: KanflowAuth, action: Action) -> Result<Value, &'static str> {
        match action {
            Action::List => {
                let rows = sqlx::query_as::<_, (Uuid, String)>(
                    "SELECT id, label FROM calendar_selections WHERE subject = $1 ORDER BY label, id")
                    .bind(&user.sub).fetch_all(&self.pool).await.map_err(|_| "unavailable")?;
                Ok(Value::Array(
                    rows.into_iter()
                        .map(|(id, label)| json!({ "id": id, "label": label }))
                        .collect(),
                ))
            }
            Action::Choose => {
                let _guard = self.chooser.try_acquire().map_err(|_| "chooser_busy")?;
                let chosen = self.invoke(&["choose"], 120).await?;
                let calendar = chosen["id"].as_str().ok_or("invalid_response")?.to_owned();
                let label = chosen["label"].as_str().ok_or("invalid_response")?;
                let id = sqlx::query_scalar::<_, Uuid>(
                    "INSERT INTO calendar_selections (id, subject, calendar_id, label)
                     VALUES ($1, $2, $3, $4) ON CONFLICT (subject, calendar_id)
                     DO UPDATE SET label = EXCLUDED.label RETURNING id",
                )
                .bind(Uuid::new_v4())
                .bind(user.sub)
                .bind(calendar)
                .bind(label)
                .fetch_one(&self.pool)
                .await
                .map_err(|_| "unavailable")?;
                Ok(json!({"id": id, "label": label}))
            }
            Action::Events { id, start, end } => {
                if !valid_range(start, end) {
                    return Err("invalid_range");
                }
                let calendar = sqlx::query_scalar::<_, String>(
                    "SELECT calendar_id FROM calendar_selections WHERE id = $1 AND subject = $2",
                )
                .bind(id)
                .bind(user.sub)
                .fetch_optional(&self.pool)
                .await
                .map_err(|_| "unavailable")?
                .ok_or("reconnect")?;
                self.invoke(
                    &["events", &calendar, &start.to_string(), &end.to_string()],
                    20,
                )
                .await
            }
            Action::Remove { id } => {
                sqlx::query("DELETE FROM calendar_selections WHERE id = $1 AND subject = $2")
                    .bind(id)
                    .bind(user.sub)
                    .execute(&self.pool)
                    .await
                    .map_err(|_| "unavailable")?;
                Ok(Value::Null)
            }
        }
    }
}

fn valid_range(start: i64, end: i64) -> bool {
    start < end
        && end.saturating_sub(start) <= 44 * 86_400_000
        && chrono::DateTime::from_timestamp_millis(start).is_some()
        && chrono::DateTime::from_timestamp_millis(end).is_some()
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Action {
    List,
    Choose,
    Events { id: Uuid, start: i64, end: i64 },
    Remove { id: Uuid },
}

pub async fn status(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    headers: HeaderMap,
) -> Json<Value> {
    Json(json!({"available": state.calendar.is_some_and(|c| c.allowed(&user, &headers))}))
}

pub async fn read(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    headers: HeaderMap,
    Json(action): Json<Action>,
) -> Response {
    let Some(reader) = state.calendar.filter(|c| c.allowed(&user, &headers)) else {
        return (StatusCode::FORBIDDEN, Json(json!({"error":"unavailable"}))).into_response();
    };
    match reader.handle(user, action).await {
        Ok(value) => ([(header::CACHE_CONTROL, "no-store")], Json(value)).into_response(),
        Err(error) => (StatusCode::BAD_REQUEST, Json(json!({"error":error}))).into_response(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_windows_allow_six_weeks_across_dst() {
        assert!(valid_range(0, 42 * 86_400_000 + 3_600_000));
        assert!(!valid_range(0, 0));
        assert!(!valid_range(0, 45 * 86_400_000));
        assert!(!valid_range(i64::MIN, i64::MAX));
    }
}
