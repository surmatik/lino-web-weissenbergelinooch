import csv
import json
import statistics
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import urlopen

SLF = 'https://measurement-api.slf.ch/public/api/'
ELM = 'https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/elm/ogd-smn_elm_t_now.csv'
PLOTS = {'3BR0': ('Braunwald', 1310), '3FB0': ('Flumserberg', 1310), '3EL0': ('Elm', 1690)}
IMIS = {'ELM2': ('Chüebodensee', 2058), 'ENG2': ('Fitteren', 2162)}


def read(url):
    with urlopen(url, timeout=15) as response:
        return response.read()


def collect(now):
    values = []

    def add(code, meta, rows, hours=3):
        samples = []
        for row in rows:
            if row.get('station_code') != code:
                continue
            try:
                stamp = datetime.fromisoformat(row['measure_date'].replace('Z', '+00:00'))
                depth = float(row['HS'])
                if 0 <= (now-stamp).total_seconds() <= hours*3600 and 0 <= depth <= 800:
                    samples.append((stamp, depth))
            except (TypeError, KeyError, ValueError):
                continue
        if samples:
            recent = sorted(samples)[-3:]
            values.append(dict(code=code, name=meta[0], altitude=meta[1],
                               at=recent[-1][0].isoformat(),
                               cm=round(statistics.median(x[1] for x in recent), 1)))

    try:
        rows = csv.DictReader(read(ELM).decode('utf-8-sig').splitlines(), delimiter=';')
        add('ELM', ('Elm Tal', 958), (
            dict(station_code=r['station_abbr'], HS=r['htoauts0'],
                 measure_date=datetime.strptime(r['reference_timestamp'], '%d.%m.%Y %H:%M')
                 .replace(tzinfo=timezone.utc).isoformat()) for r in rows if r.get('htoauts0')))
    except Exception as exc:
        print('ELM', exc, file=sys.stderr)
    try:
        plots = json.loads(read(SLF+'study-plot/measurements'))
        for code, meta in PLOTS.items():
            add(code, meta, plots, 12)
    except Exception as exc:
        print('SLF plots', exc, file=sys.stderr)
    for code, meta in IMIS.items():
        try:
            add(code, meta, json.loads(read(SLF+'imis/station/'+code+'/measurements')))
        except Exception as exc:
            print(code, exc, file=sys.stderr)
    return values


def snapshot(values, now):
    heights = {v['altitude'] for v in values}
    if 958 not in heights or not heights.intersection((1310, 1690)) or max(heights)<2000:
        raise ValueError('Insufficient elevation coverage, retaining previous snapshot')
    # Pool adjacent decreasing estimates, weighting each station equally.
    groups = []
    for h in sorted(heights):
        fractions = [min(v['cm']/10, 1) for v in values if v['altitude']==h]
        groups.append(([h], fractions))
        while len(groups)>1 and statistics.mean(groups[-2][1])>statistics.mean(groups[-1][1]):
            levels, samples = groups.pop()
            groups[-1][0].extend(levels)
            groups[-1][1].extend(samples)
    curve = [[h, round(statistics.mean(samples), 3)] for levels, samples in groups for h in levels]
    return dict(updated=now.isoformat(), stations=values, curve=curve)


if __name__ == '__main__':
    now = datetime.now(timezone.utc).replace(microsecond=0)
    result = snapshot(collect(now), now)
    path = Path(sys.argv[1])
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(result, ensure_ascii=False)+'\n')
    tmp.chmod(0o644)
    tmp.replace(path)
    print(result['updated'], result['curve'])

