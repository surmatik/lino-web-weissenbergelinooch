-- Bootstrap for a new PostgreSQL database. Existing schedules are preserved.
BEGIN;
CREATE TABLE IF NOT EXISTS public.webcam1 (
    id serial PRIMARY KEY,
    "timestamp" timestamp without time zone,
    filename varchar(255)
);
-- raw/... stores UTC wall time. Older filenames use Zurich wall time.
CREATE TABLE IF NOT EXISTS public.webcam_schedule (
    id integer PRIMARY KEY CHECK (id = 1),
    start_time time(0) NOT NULL,
    end_time time(0) NOT NULL,
    CHECK (start_time <> end_time),
    CHECK (extract(second FROM start_time) = 0 AND extract(second FROM end_time) = 0)
);
INSERT INTO public.webcam_schedule (id, start_time, end_time)
VALUES (1, '08:00', '17:00') ON CONFLICT (id) DO NOTHING;
COMMIT;
