"""Read or update the webcam schedule using its dedicated database role."""

import json
import sys
from datetime import time
from pathlib import Path

import psycopg2


def main():
    args = sys.argv[1:]
    if args and (len(args) != 3 or args[0] != "set"):
        raise SystemExit("Expected no arguments or: set START END")
    config = json.loads(Path("/config/.weissenberge-db.json").read_text())
    with psycopg2.connect(**config, connect_timeout=5, options="-c statement_timeout=5000") as conn:
        with conn.cursor() as cursor:
            if args:
                start, end = (time.fromisoformat(arg).replace(second=0, microsecond=0) for arg in args[1:])
                if start == end:
                    raise SystemExit("Start und Ende müssen verschieden sein.")
                cursor.execute(
                    "UPDATE public.webcam_schedule SET start_time = %s, end_time = %s WHERE id = 1",
                    (start, end),
                )
            cursor.execute("SELECT start_time, end_time FROM public.webcam_schedule WHERE id = 1")
            start, end = cursor.fetchone()
    print(json.dumps({"start": start.isoformat(), "end": end.isoformat()}))


if __name__ == "__main__":
    main()
