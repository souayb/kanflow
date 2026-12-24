-- Only the native picker can grant access. Event data stays in EventKit.
CREATE TABLE calendar_selections (
    id UUID PRIMARY KEY,
    subject TEXT NOT NULL,
    calendar_id TEXT NOT NULL,
    label TEXT NOT NULL,
    UNIQUE (subject, calendar_id)
);
