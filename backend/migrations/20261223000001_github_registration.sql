-- Optional one-time GitHub App registration. Environment credentials take priority.
CREATE TABLE github_app_registration (
    id SMALLINT PRIMARY KEY CHECK (id = 1),
    client_id TEXT NOT NULL,
    client_secret TEXT NOT NULL,
    slug TEXT NOT NULL
);
