(() => {
  const zone = 'Europe/Zurich';
  const clock = new Intl.DateTimeFormat('de-CH', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: zone });
  const title = new Intl.DateTimeFormat('de-CH', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'long' });
  const compass = 'N NNO NO ONO O OSO SO SSO S SSW SW WSW W WNW NW NNW'.split(' ');
  const content = document.getElementById('sky-content');
  const heading = document.getElementById('sky-day');
  const time = stamp => clock.format(stamp * 1000);
  const direction = az => compass[Math.round(az / 22.5) % 16] + ' · ' + az.toFixed(1) + '°';
  let day;
  let midnight;
  let loading = false;

  function contact(body, rising) {
    const list = body.events.filter(event => event.kind === 'edge' && event.up === rising);
    const event = rising ? list[0] : list.at(-1);
    const label = rising ? '↗ Aufgang' : '↘ Untergang';
    return '<div><span>' + label + '</span><strong>' + (event ? time(event.t + 30) : '—') +
      '</strong><span>' + (event ? direction(event.az) : 'Kein Wechsel') + '</span></div>';
  }

  function draw(canvas, body, index) {
    const width = canvas.clientWidth;
    if (!width) return;
    const height = 155;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio, ratio);
    const style = getComputedStyle(canvas);
    const accent = style.getPropertyValue('--accent');
    const ridge = style.getPropertyValue('--ridge');
    const top = Math.ceil(Math.max(...body.samples.map(point => Math.max(point[1], point[2]))) / 10) * 10 + 5;
    const x = i => 25 + (width - 37) * i / body.samples.length;
    const y = altitude => 129 - 119 * altitude / top;
    ctx.font = '11px system-ui';
    ctx.fillStyle = style.color;
    ctx.strokeStyle = style.color;
    ctx.textAlign = 'right';
    for (let degrees = 0; degrees < top; degrees += top > 45 ? 20 : 10) {
      ctx.fillText(degrees + '°', 22, y(degrees) + 3);
      ctx.globalAlpha = .13;
      ctx.fillRect(25, y(degrees), width - 37, 1);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'center';
    for (let i = 0; i < body.samples.length; i += 60) {
      const hour = Number(time(day.start + 60 * i).split(':')[0]);
      if (hour % 6 === 0) ctx.fillText(String(hour).padStart(2, '0'), x(i), 146);
    }
    ctx.fillText('24', width - 12, 146);
    ctx.save();
    ctx.beginPath();
    ctx.rect(24, 0, width - 34, 130);
    ctx.clip();
    ctx.lineJoin = 'round';
    const ground = body.terrain || body.samples.map(point => point[2]);
    ctx.beginPath();
    ground.forEach((value, i) => ctx.lineTo(x(i), y(value)));
    ctx.strokeStyle = ridge;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.lineTo(width - 12, 129);
    ctx.lineTo(25, 129);
    ctx.fillStyle = ridge;
    ctx.globalAlpha = .32;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (body.terrain) {
      ctx.beginPath();
      body.samples.forEach((point, i) => ctx.lineTo(x(i), y(point[2])));
      for (let i = ground.length - 1; i >= 0; i--) ctx.lineTo(x(i), y(ground[i]));
      ctx.closePath();
      ctx.fillStyle = style.getPropertyValue('--canopy');
      ctx.globalAlpha = .8;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.3;
    ctx.beginPath();
    body.samples.forEach((point, i) => ctx.lineTo(x(i), y(point[1])));
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.globalAlpha = .55;
    ctx.fillRect(x(index), 4, 1, 125);
    ctx.globalAlpha = 1;
    if (body.samples[index][1] >= 0) {
      ctx.beginPath();
      ctx.arc(x(index), y(body.samples[index][1]), 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function render() {
    heading.textContent = title.format(day.start * 1000) + ' · ';
    clearTimeout(midnight);
    midnight = setTimeout(refresh, Math.max(500, day.end * 1000 - Date.now() + 100));
    content.innerHTML = ['sun', 'moon'].map(id => {
      const name = id === 'sun' ? 'Sonne' : 'Mond';
      const body = day[id];
      return '<article class="sky-body sky-' + id + '"><div class="sky-heading"><h3><i class="sky-orb"></i>' +
        name + '</h3><small></small></div><div class="sky-pair">' + contact(body, true) + contact(body, false) +
        '</div><canvas role="img" aria-label="Tagesbahn ' + name + ' und Horizont mit Bewuchs in Grad"></canvas>' +
        '<div class="sky-controls"><span>' + (id === 'sun' ? 'Sonnenbahn' : 'Mondbahn') + '</span><span>Gelände</span>' +
        (body.terrain ? '<span>Bewuchs</span>' : '') + '</div>' +
        '<div class="sky-position"></div></article>';
    }).join('');
  }

  async function refresh() {
    if (loading) return;
    if (day?.date !== calendar.format(Date.now())) {
      loading = true;
      try {
        const response = await fetch('/api/himmel', { cache: 'no-cache' });
        if (!response.ok) throw new Error('Missing sky data');
        const next = await response.json();
        if (next.date !== calendar.format(Date.now())) throw new Error('Outdated sky data');
        day = next;
        render();
      } catch {
        day = null;
        heading.textContent = '';
        content.textContent = 'Die heutigen Zeiten sind gerade nicht verfügbar.';
        return;
      } finally {
        loading = false;
      }
    }
    const index = Math.floor((Date.now() / 1000 - day.start) / 60);
    for (const id of ['sun', 'moon']) {
      const body = day[id];
      const card = content.querySelector('.sky-' + id);
      const [az, alt, , illumination] = body.samples[index];
      const last = body.events.filter(event => event.kind === 'edge' && event.t <= Date.now() / 1000).at(-1);
      const visible = last?.up ?? body.visibleAtStart;
      card.querySelector('.sky-heading small').textContent = id === 'moon'
        ? body.phase + ' · ' + illumination.toFixed(1) + ' % beleuchtet'
        : (visible ? 'Über dem Horizont' : 'Hinter dem Horizont');
      card.querySelector('.sky-position').textContent = 'Jetzt · ' + direction(az) + ' · Höhe ' + alt.toFixed(1) + '°';
      draw(card.querySelector('canvas'), body, index);
    }
  }

  refresh();
  setInterval(refresh, 30000);
  window.addEventListener('resize', refresh);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('pageshow', refresh);
})();
