"""Daily terrain contacts. Only the public daily summary leaves the calculator."""
import json
import math
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import ephem

ZONE = ZoneInfo("Europe/Zurich")
CONTACTS = ("flat", "edge", "center", "full")


def bounds(day):
    start = datetime.combine(day, datetime.min.time(), ZONE)
    return int(start.timestamp()), int((start + timedelta(days=1)).timestamp())


def horizon(profile, az):
    size = len(profile)
    index = (az % 360) * size / 360
    left = math.floor(index)
    fraction = index-left
    return profile[left % size]*(1-fraction) + profile[(left+1) % size]*fraction


def clearance(profile, az, altitude, radius):
    center = altitude-horizon(profile, az)
    first, full = center+radius, center-radius
    # Vertical slices of the apparent disk, accounting for azimuth convergence.
    width = radius / max(0.01, math.cos(math.radians(altitude)))
    for i in range(-24, 25):
        x = i / 24
        offset = radius * math.sqrt(1-x*x)
        gap = altitude-horizon(profile, az+x*width)
        first, full = max(first, gap+offset), min(full, gap-offset)
    return altitude+radius, first, center, full


def phase_name(day):
    angle = (ephem.Moon(day).hlon - ephem.Sun(day).hlon) % (2*math.pi)
    # Sun.hlon is Earth's heliocentric longitude.
    names = ["Neumond", "Zunehmende Sichel", "Erstes Viertel", "Zunehmender Mond",
             "Vollmond", "Abnehmender Mond", "Letztes Viertel", "Abnehmende Sichel"]
    return names[round((angle+math.pi)*4/math.pi) % 8]


def calculate(data, day, body_type):
    start, end = bounds(day)
    obs = ephem.Observer()
    site = data["site"]
    obs.lat, obs.lon = str(site["lat"]), str(site["lon"])
    obs.elevation = data["observer"]
    obs.pressure = site.get("pressure", 1013.25*(1-2.25577e-5*obs.elevation)**5.25588)
    obs.temp = site.get("temperature", 0)
    body = body_type()
    profile = [entry[0] for entry in data["horizon"]]

    # Only contact signs are needed. With a projected half-width <= 1 degree
    # the whole disk lies within the current degree bin and its two neighbours.
    # Include both interpolation endpoints and wrap at true north.
    sector = len(profile)/360
    bounds_by_degree = []
    for degree in range(360):
        values = [profile[i % len(profile)] for i in
                  range(math.floor((degree-1)*sector), math.ceil((degree+2)*sector)+1)]
        bounds_by_degree.append((min(values), max(values)))

    def position(stamp):
        obs.date = datetime.fromtimestamp(stamp, timezone.utc)
        body.compute(obs)
        az, alt, radius = map(math.degrees, (body.az, body.alt, body.radius))
        if radius <= math.cos(math.radians(alt)):
            low_angle, high_angle = bounds_by_degree[int(az) % 360]
            if alt+radius < low_angle:
                return az, alt, (alt+radius, -1, -1, -1)
            if alt-radius > high_angle:
                return az, alt, (alt+radius, 1, 1, 1)
        return az, alt, clearance(profile, az, alt, radius)

    previous = position(start-1)[2]
    events, samples, ground = [], [], []
    for stamp in range(start, end+1, 5):
        stamp = min(stamp, end-1)
        az, alt, gaps = position(stamp)
        if (stamp-start) % 60 == 0:
            point = [round(az, 2), round(alt, 2), round(horizon(profile, az), 2)]
            if body_type == ephem.Moon:
                point.append(round(body.phase, 1))
            samples.append(point)
            if "terrain" in data:
                ground.append(round(horizon(data["terrain"], az), 2))
        for index, kind in enumerate(CONTACTS):
            rising = gaps[index] >= 0
            if rising == (previous[index] >= 0):
                continue
            low, high = max(start-1, stamp-5), stamp
            while high-low > 1:
                mid = (low+high)//2
                if (position(mid)[2][index] >= 0) == rising:
                    high = mid
                else:
                    low = mid
            events.append(dict(t=high, kind=kind, up=rising, az=round(position(high)[0], 2)))
        previous = gaps
    events.sort(key=lambda event: event["t"])
    result = dict(events=events, samples=samples, visibleAtStart=position(start)[2][1] >= 0)
    if "terrain" in data:
        result["terrain"] = ground
    if body_type == ephem.Moon:
        result["phase"] = phase_name(ephem.Date(datetime.fromtimestamp((start+end)/2, timezone.utc)))
    return result


def generate(profile, day, output):
    start, end = bounds(day)
    path = output / f"{day}.json"
    if path.exists() and path.stat().st_mtime > max(profile.stat().st_mtime, Path(__file__).stat().st_mtime):
        return
    data = json.loads(profile.read_text())
    result = dict(date=str(day), start=start, end=end, sun=calculate(data, day, ephem.Sun),
                  moon=calculate(data, day, ephem.Moon))
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False))
    temp.replace(path)


if __name__ == "__main__":
    today = date.fromisoformat(sys.argv[3]) if len(sys.argv) > 3 else datetime.now(ZONE).date()
    for offset in range(1 if len(sys.argv) > 3 else 3):
        generate(Path(sys.argv[1]), today+timedelta(days=offset), Path(sys.argv[2]))
