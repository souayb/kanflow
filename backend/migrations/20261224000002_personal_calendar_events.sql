CREATE TABLE personal_calendar_events (
    subject TEXT NOT NULL,
    id UUID NOT NULL,
    title TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
    notes TEXT NOT NULL CHECK (char_length(notes) <= 4000),
    start_ms BIGINT NOT NULL,
    end_ms BIGINT NOT NULL CHECK (end_ms > start_ms),
    all_day BOOLEAN NOT NULL,
    PRIMARY KEY (subject, id)
);
CREATE INDEX personal_events_range ON personal_calendar_events (subject, start_ms, end_ms);
