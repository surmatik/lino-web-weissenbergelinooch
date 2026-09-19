(() => {
  const mainImage = document.getElementById('main-image');
  const bgImage = document.getElementById('bg-image');
  const scrubber = document.getElementById('scrubber');
  const filmstrip = document.getElementById('filmstrip');
  const scrubLabel = document.getElementById('scrub-label');
  const stampDate = document.getElementById('stamp-date');
  const stampTime = document.getElementById('stamp-time');
  const tempEl = document.getElementById('temp-reading');
  const thumbs = filmstrip ? Array.from(filmstrip.querySelectorAll('.thumb')) : [];

  if (!mainImage || !thumbs.length) return;

  const cfg = window.WEISSENBERGE || {};
  const refreshMs = cfg.refreshMs || 15 * 60 * 1000;
  let activeIndex = 0;
  let liveMode = true;

  function withoutSeconds(value) {
    if (!value || value === '—') return value || '—';
    const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?/);
    if (!match) return String(value);
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }

  if (stampTime) {
    stampTime.textContent = withoutSeconds(stampTime.textContent);
  }

  function updateScrubFill(index) {
    if (!scrubber || thumbs.length <= 1) return;
    const pct = (index / (thumbs.length - 1)) * 100;
    scrubber.style.background = `linear-gradient(90deg, var(--slate) 0%, rgba(74, 97, 108, 0.45) ${pct}%, rgba(36, 48, 55, 0.15) ${pct}%)`;
  }

  function setActive(index, { scroll = true } = {}) {
    if (index < 0 || index >= thumbs.length) return;
    activeIndex = index;
    const thumb = thumbs[index];
    liveMode = thumb.dataset.isLive === '1';

    thumbs.forEach((el, i) => {
      el.classList.toggle('is-active', i === index);
    });

    const url = thumb.dataset.url;
    const bust = liveMode ? Date.now() : '';
    const nextSrc = bust ? `${url}?t=${bust}` : url;
    mainImage.src = nextSrc;
    if (bgImage && liveMode) bgImage.src = nextSrc;

    if (stampDate) stampDate.textContent = thumb.dataset.date || '—';
    if (stampTime) stampTime.textContent = withoutSeconds(thumb.dataset.time || '—');
    if (scrubLabel) {
      scrubLabel.textContent = liveMode
        ? 'Live'
        : `${thumb.dataset.date || ''} ${withoutSeconds(thumb.dataset.time || '')}`.trim();
    }
    if (scrubber) scrubber.value = String(index);
    updateScrubFill(index);

    if (scroll) {
      thumb.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }

  thumbs.forEach((thumb) => {
    thumb.addEventListener('click', () => {
      setActive(Number(thumb.dataset.index));
    });
  });

  if (scrubber) {
    scrubber.addEventListener('input', () => {
      setActive(Number(scrubber.value), { scroll: true });
    });
  }

  if (filmstrip) {
    filmstrip.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setActive(Math.min(activeIndex + 1, thumbs.length - 1));
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setActive(Math.max(activeIndex - 1, 0));
      }
    });
  }

  async function refreshLive() {
    try {
      const response = await fetch('/api/status', { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();

      if (tempEl && data.temperature !== null && data.temperature !== undefined) {
        tempEl.innerHTML = `${data.temperature}<span class="temp-unit">°C</span>`;
      }

      const liveThumb = thumbs.find((thumb) => thumb.dataset.isLive === '1');
      if (liveThumb && data.live) {
        liveThumb.dataset.date = data.live.dateLabel || '—';
        liveThumb.dataset.time = withoutSeconds(data.live.timeLabel || '—');
        liveThumb.dataset.ago =
          data.live.minutesAgo === null || data.live.minutesAgo === undefined
            ? ''
            : String(data.live.minutesAgo);
        liveThumb.dataset.url = data.live.url;
      }

      if (liveMode) {
        const liveUrl = (data.live && data.live.url) || mainImage.dataset.liveUrl;
        const nextSrc = `${liveUrl}?t=${Date.now()}`;
        mainImage.src = nextSrc;
        if (bgImage) bgImage.src = nextSrc;
        if (stampDate) stampDate.textContent = data.live?.dateLabel || stampDate.textContent;
        if (stampTime) stampTime.textContent = withoutSeconds(data.live?.timeLabel || stampTime.textContent);
        if (scrubLabel) scrubLabel.textContent = 'Live';
      }
    } catch (_) {
      // Keep last known frame if refresh fails.
    }
  }

  setInterval(refreshLive, refreshMs);
  setTimeout(refreshLive, 30_000);
  updateScrubFill(0);
})();
