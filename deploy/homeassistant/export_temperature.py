"""Publish outdoor sensor readings and their timestamps for the public website."""

import json
import math
import os
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

directory = Path("/config/weissenberge/public-weather")


def reading(args):
    try:
        value, stamp = map(float, args)
        if math.isfinite(value) and math.isfinite(stamp):
            return value, stamp
    except ValueError:
        pass
    return None, None


temperature, observed_at = reading(sys.argv[1:3])
humidity, humidity_at = reading(sys.argv[3:5])
sun, sun_at = reading(sys.argv[5:7])
if humidity is not None and not 0 <= humidity <= 100:
    humidity = humidity_at = None

payload = {
    "sunTemperature": sun,
    "sunAt": sun_at,
    "humidity": humidity,
    "humidityAt": humidity_at,
    "temperature": temperature,
    "observedAt": observed_at,
    "exportedAt": datetime.now(timezone.utc).timestamp(),
}
with tempfile.NamedTemporaryFile(mode="w", dir=directory, delete=False) as output:
    temporary = Path(output.name)
    json.dump(payload, output, allow_nan=False)
temporary.chmod(0o644)
os.replace(temporary, directory / "temperature.json")
