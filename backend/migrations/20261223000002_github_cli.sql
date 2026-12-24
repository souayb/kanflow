-- Local GitHub CLI credentials stay in the OS credential store.
ALTER TABLE github_integration
    DROP CONSTRAINT github_integration_auth_method_check,
    ALTER COLUMN access_token DROP NOT NULL,
    ADD COLUMN cli_account BIGINT,
    ADD COLUMN cli_subject TEXT,
    ADD CONSTRAINT github_integration_auth_method_check CHECK (
        (auth_method IN ('pat', 'github_app') AND access_token IS NOT NULL
            AND cli_account IS NULL AND cli_subject IS NULL)
        OR (auth_method = 'github_cli' AND access_token IS NULL AND refresh_token IS NULL
            AND cli_account IS NOT NULL AND cli_subject IS NOT NULL)
    );
