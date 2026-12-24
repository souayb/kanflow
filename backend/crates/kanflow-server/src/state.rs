use std::collections::HashMap;
use std::sync::Arc;
use std::sync::{Mutex, RwLock};
use std::time::{Duration, Instant};

use mongodb::Database;
use sqlx::PgPool;

use crate::auth::AuthConfig;
use crate::config::{GithubAppConfig, GithubCredential};
use crate::github::GithubClient;

pub struct PendingGithubAuth {
    pub subject: String,
    pub verifier: String,
    pub selection_id: String,
    pub created_at: Instant,
}

#[derive(Clone)]
pub struct GithubSelection {
    pub subject: String,
    pub credential: GithubCredential,
    pub refresh_token: Option<String>,
    pub created_at: Instant,
}

const AUTH_TTL: Duration = Duration::from_secs(600);

pub struct Registration {
    pub frontend: String,
    pub callback: String,
    pub operator: Option<String>,
    pub pending: Mutex<Option<(String, Instant)>>,
}

#[derive(Clone)]
pub struct AppState {
    pub pg: Option<PgPool>,
    pub mongo: Option<Database>,
    /// Present when `KEYCLOAK_URL` + `KEYCLOAK_REALM` are configured.
    pub auth: Option<Arc<AuthConfig>>,
    /// Runtime GitHub client. It can be replaced when an authenticated user
    /// configures or disconnects the integration without restarting the server.
    github: Arc<RwLock<Option<GithubClient>>>,
    github_app: Arc<RwLock<Option<Arc<GithubAppConfig>>>>,
    pub calendar: Option<Arc<crate::handlers::calendar::LocalCalendar>>,
    pub local_cli: Option<Arc<crate::local_access::LocalAccess>>,
    pub registration: Option<Arc<Registration>>,
    github_selections: Arc<Mutex<HashMap<String, GithubSelection>>>,
    pending_github_auth: Arc<Mutex<HashMap<String, PendingGithubAuth>>>,
}

impl AppState {
    pub fn new(pg: Option<PgPool>, mongo: Option<Database>, auth: Option<Arc<AuthConfig>>) -> Self {
        Self {
            pg,
            mongo,
            auth,
            github: Arc::new(RwLock::new(None)),
            github_app: Arc::default(),
            calendar: None,
            local_cli: None,
            registration: None,
            github_selections: Arc::default(),
            pending_github_auth: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Attach a configured GitHub client (builder-style, used at startup).
    pub fn with_github(self, github: Option<GithubClient>) -> Self {
        self.set_github(github);
        self
    }

    pub fn github_restricted(&self, user: &crate::auth::KanflowAuth) -> bool {
        self.github.read().map_or(true, |g| {
            g.as_ref().is_some_and(|client| !client.available_to(user))
        })
    }

    pub fn github_client(&self, user: &crate::auth::KanflowAuth) -> Option<GithubClient> {
        self.github
            .read()
            .ok()?
            .clone()
            .filter(|client| client.available_to(user))
    }

    pub fn set_github(&self, github: Option<GithubClient>) {
        if let Ok(mut current) = self.github.write() {
            *current = github;
        }
    }

    pub fn with_github_app(self, config: Option<GithubAppConfig>) -> Self {
        if let Some(app) = config {
            self.set_github_app(app);
        }
        self
    }

    pub fn github_app(&self) -> Option<Arc<GithubAppConfig>> {
        self.github_app.read().ok()?.clone()
    }

    pub fn set_github_app(&self, app: GithubAppConfig) {
        if let Ok(mut slot) = self.github_app.write() {
            *slot = Some(Arc::new(app));
        }
    }

    pub fn store_pending_github_auth(&self, state: String, pending: PendingGithubAuth) {
        if let Ok(mut entries) = self.pending_github_auth.lock() {
            entries.retain(|_, value| value.created_at.elapsed() < AUTH_TTL);
            entries.insert(state, pending);
        }
    }

    pub fn take_pending_github_auth(&self, state: &str) -> Option<PendingGithubAuth> {
        self.pending_github_auth
            .lock()
            .ok()
            .and_then(|mut entries| entries.remove(state))
            .filter(|pending| pending.created_at.elapsed() < AUTH_TTL)
    }

    pub fn store_selection(&self, id: String, selection: GithubSelection) {
        if let Ok(mut entries) = self.github_selections.lock() {
            entries.retain(|_, v| v.created_at.elapsed() < AUTH_TTL);
            entries.insert(id.clone(), selection);
        }
        let selections = Arc::downgrade(&self.github_selections);
        tokio::spawn(async move {
            tokio::time::sleep(AUTH_TTL).await;
            if let Some(entries) = selections.upgrade() {
                if let Ok(mut entries) = entries.lock() {
                    entries.remove(&id);
                }
            }
        });
    }

    pub fn selection(&self, id: &str, subject: &str, consume: bool) -> Option<GithubSelection> {
        let mut entries = self.github_selections.lock().ok()?;
        let selection = entries.get(id)?;
        if selection.subject != subject || selection.created_at.elapsed() >= AUTH_TTL {
            return None;
        }
        if consume {
            entries.remove(id)
        } else {
            Some(selection.clone())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn repository_selection_is_user_bound_short_lived_and_single_use() {
        let state = AppState::new(None, None, None);
        let pending = GithubSelection {
            subject: "alice".into(),
            credential: GithubCredential::Token("fixture".into()),
            refresh_token: None,
            created_at: Instant::now(),
        };
        state.store_selection("current".into(), pending.clone());
        assert!(state.selection("current", "bob", true).is_none());
        assert!(state.selection("current", "alice", false).is_some());
        assert!(state.selection("current", "alice", true).is_some());
        assert!(state.selection("current", "alice", true).is_none());
        state.store_selection(
            "old".into(),
            GithubSelection {
                created_at: Instant::now() - AUTH_TTL,
                ..pending
            },
        );
        assert!(state.selection("old", "alice", false).is_none());
    }
}
