//! Account-owned calendar events. All-day boundaries use UTC midnight as a date-only encoding.
use crate::{auth::KanflowAuth, state::AppState};
use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const DAY: i64 = 86_400_000;

#[derive(Deserialize)]
pub struct Window {
    start: i64,
    end: i64,
}

#[derive(Deserialize, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    id: Uuid,
    title: String,
    notes: String,
    #[sqlx(rename = "start_ms")]
    start: i64,
    #[sqlx(rename = "end_ms")]
    end: i64,
    all_day: bool,
}

impl Event {
    fn valid(&self) -> bool {
        !self.title.trim().is_empty()
            && self.title.chars().count() <= 200
            && self.notes.chars().count() <= 4000
            && self.start < self.end
            && self.start >= -62135596800000
            && self.end <= 253402300800000
            && (!self.all_day || (self.start % DAY == 0 && self.end % DAY == 0))
    }
}

pub async fn list(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    Query(window): Query<Window>,
) -> Result<impl IntoResponse, StatusCode> {
    if window.start >= window.end || window.end.saturating_sub(window.start) > 44 * DAY {
        return Err(StatusCode::BAD_REQUEST);
    }
    // Include a day on either side for floating dates in any local time zone.
    let events = sqlx::query_as::<_, Event>(
        "SELECT id,title,notes,start_ms,end_ms,all_day FROM personal_calendar_events
        WHERE subject=$1 AND start_ms < $2 AND end_ms > $3 ORDER BY start_ms",
    )
    .bind(user.sub)
    .bind(window.end.saturating_add(DAY))
    .bind(window.start.saturating_sub(DAY))
    .fetch_all(state.pg.as_ref().ok_or(StatusCode::SERVICE_UNAVAILABLE)?)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(events)))
}

pub async fn save(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    Path(id): Path<Uuid>,
    Json(event): Json<Event>,
) -> Result<StatusCode, StatusCode> {
    if event.id != id || !event.valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    sqlx::query("INSERT INTO personal_calendar_events(subject,id,title,notes,start_ms,end_ms,all_day)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(subject,id) DO UPDATE SET
        title=excluded.title, notes=excluded.notes, start_ms=excluded.start_ms, end_ms=excluded.end_ms, all_day=excluded.all_day")
        .bind(user.sub).bind(id).bind(event.title.trim()).bind(event.notes).bind(event.start).bind(event.end).bind(event.all_day)
        .execute(state.pg.as_ref().ok_or(StatusCode::SERVICE_UNAVAILABLE)?)
        .await.map_err(|_|StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn remove(
    State(state): State<AppState>,
    Extension(user): Extension<KanflowAuth>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, StatusCode> {
    sqlx::query("DELETE FROM personal_calendar_events WHERE subject=$1 AND id=$2")
        .bind(user.sub)
        .bind(id)
        .execute(state.pg.as_ref().ok_or(StatusCode::SERVICE_UNAVAILABLE)?)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(StatusCode::NO_CONTENT)
}
