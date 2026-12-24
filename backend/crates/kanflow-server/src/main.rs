//! Kanflow API server entrypoint.

use anyhow::Context;
use kanflow_server::auth::{fetch_and_cache_jwks, AuthConfig};
use kanflow_server::config::GithubCredential;
use kanflow_server::config::{GithubConfig, ServerConfig};
use kanflow_server::github::GithubClient;
use kanflow_server::router;
use kanflow_server::state::AppState;
use mongodb::options::ClientOptions;
use mongodb::Client;
use sqlx::postgres::PgPoolOptions;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::from_default_env().add_directive("kanflow_server=info".parse()?),
        )
        .init();

    let cfg = ServerConfig::from_env();

    let pg = if let Some(ref url) = cfg.database_url {
        let pool = PgPoolOptions::new()
            .max_connections(10)
            .connect(url)
            .await
            .context("connect postgres")?;
        sqlx::migrate!("../../migrations")
            .run(&pool)
            .await
            .context("run migrations")?;
        Some(pool)
    } else {
        tracing::warn!("DATABASE_URL not set — Postgres routes return 503");
        None
    };

    let mongo = if let Some(ref uri) = cfg.mongo_uri {
        let opts = ClientOptions::parse(uri).await.context("parse mongo uri")?;
        let client = Client::with_options(opts).context("mongo client")?;
        let db = client.database(&cfg.mongo_db);
        tracing::info!(db = %cfg.mongo_db, "connected to MongoDB");
        Some(db)
    } else {
        tracing::warn!("MONGO_URI not set — Mongo routes return 503");
        None
    };

    // ── Keycloak JWT auth ──────────────────────────────────────────────────
    let auth = if let (Some(jwks_url), Some(issuer)) = (cfg.jwks_url(), cfg.token_issuer()) {
        tracing::info!(%jwks_url, "Keycloak auth enabled");
        let ac = AuthConfig::new(jwks_url, issuer);
        // Pre-warm JWKS cache; warn (don't crash) if KC is not yet reachable
        if let Err(e) = fetch_and_cache_jwks(&ac).await {
            tracing::warn!("Could not pre-fetch JWKS (KC may still be starting): {e}");
        }
        Some(ac)
    } else {
        tracing::warn!(
            "KEYCLOAK_URL / KEYCLOAK_REALM not set — auth disabled (all requests permitted)"
        );
        None
    };

    // ── GitHub integration (optional) ──────────────────────────────────────
    // An in-app connection takes precedence; environment settings remain the
    // bootstrap/fallback for deployments managed entirely through secrets.
    let stored_github = if let Some(pool) = &pg {
        sqlx::query_as::<_, (Option<String>, String, String, Option<i64>, bool, Option<i64>, Option<String>)>(
            "SELECT access_token, owner, repo, project_number, owner_is_org, cli_account, cli_subject \
             FROM github_integration WHERE id = 1",
        )
        .fetch_optional(pool)
        .await
        .context("load GitHub integration")?
        .map(
            |(token, owner, repo, project_number, owner_is_org, account, subject)| GithubConfig {
                credential: match (token, account, subject) {
                    (Some(token), _, _) => GithubCredential::Token(token),
                    (None, Some(account), Some(subject)) => GithubCredential::Cli { account, subject },
                    _ => unreachable!("invalid GitHub credential shape"),
                },
                owner,
                repo,
                project_number,
                owner_is_org,
            },
        )
    } else {
        None
    };
    let github = match stored_github.or_else(|| cfg.github.clone()) {
        Some(gh) => {
            let client = GithubClient::new(gh);
            tracing::info!(repo = %client.slug(), "GitHub sync enabled");
            Some(client)
        }
        None => {
            tracing::info!("GITHUB_TOKEN/OWNER/REPO not set — GitHub sync disabled");
            None
        }
    };

    let mut state = AppState::new(pg, mongo, auth)
        .with_github(github)
        .with_github_app(cfg.github_app.clone());
    if state.github_app().is_none() {
        if let (Some(pool), Ok(frontend), Ok(callback)) = (
            &state.pg,
            std::env::var("FRONTEND_PUBLIC_URL"),
            std::env::var("GITHUB_APP_CALLBACK_URL"),
        ) {
            if let Some((client_id, client_secret, slug)) =
                sqlx::query_as::<_, (String, String, String)>(
                    "SELECT client_id, client_secret, slug FROM github_app_registration WHERE id=1",
                )
                .fetch_optional(pool)
                .await?
            {
                state.set_github_app(kanflow_server::config::GithubAppConfig {
                    client_id,
                    client_secret,
                    slug: Some(slug),
                    callback_url: callback,
                    frontend_url: frontend,
                });
            } else if std::env::var("GITHUB_APP_SETUP").as_deref() == Ok("true") {
                state.registration =
                    Some(std::sync::Arc::new(kanflow_server::state::Registration {
                        frontend,
                        callback,
                        pending: Default::default(),
                        // Single-user local development may nominate the demo account.
                        operator: std::env::var("GITHUB_APP_SETUP_EMAIL")
                            .ok()
                            .filter(|s| !s.is_empty() && cfg.host == "127.0.0.1"),
                    }));
            }
        }
    }
    if let (Ok(email), Ok(frontend)) = (
        std::env::var("GITHUB_CLI_EMAIL"),
        std::env::var("FRONTEND_PUBLIC_URL"),
    ) {
        state.local_cli =
            kanflow_server::local_access::LocalAccess::new(&cfg.host, email, &frontend)
                .map(std::sync::Arc::new);
    }
    if state.auth.is_some() {
        state.calendar = state
            .pg
            .clone()
            .and_then(|pool| {
                kanflow_server::handlers::calendar::LocalCalendar::from_env(&cfg.host, pool)
            })
            .map(std::sync::Arc::new);
    }
    let app = router(state);

    let addr = format!("{}:{}", cfg.host, cfg.port);
    let listener = tokio::net::TcpListener::bind(&addr).await.context("bind")?;
    tracing::info!(%addr, "Kanflow listening");
    axum::serve(listener, app).await.context("serve")?;
    Ok(())
}
