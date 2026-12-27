(() => {
  let mainImage = document.getElementById('main-image');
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
  let frameRequest = 0;
  let displayedIndex = 0;
  let liveSrc = mainImage.src;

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

  async function showFrame(index) {
    const request = ++frameRequest;
    const thumb = thumbs[index];
    const liveMode = thumb.dataset.isLive === '1';
    // The strip already uses full-resolution images with versioned URLs.
    const src = liveMode ? liveSrc : thumb.querySelector('img').src;
    if (mainImage.src !== src || !mainImage.naturalWidth) {
      const next = new Image();
      for (const attr of mainImage.attributes) {
        if (attr.name !== 'src') next.setAttribute(attr.name, attr.value);
      }
      next.src = src;
      try {
        await next.decode();
      } catch {
        if (request === frameRequest) selectThumb(displayedIndex);
        return;
      }
      // A slower frame must never overwrite a newer selection.
      if (request !== frameRequest) return;
      mainImage.replaceWith(next);
      mainImage = next;
      if (bgImage && liveMode) bgImage.src = src;
    }
    displayedIndex = index;
    if (stampDate) stampDate.textContent = thumb.dataset.date || '—';
    if (stampTime) stampTime.textContent = withoutSeconds(thumb.dataset.time || '—');
    if (scrubLabel) {
      scrubLabel.textContent = liveMode
        ? 'Live'
        : `${thumb.dataset.date || ''} ${withoutSeconds(thumb.dataset.time || '')}`.trim();
    }
  }

  function selectThumb(index) {
    thumbs[activeIndex].classList.remove('is-active');
    activeIndex = index;
    thumbs[index].classList.add('is-active');
    if (scrubber) scrubber.value = String(index);
    updateScrubFill(index);
  }

  const playButton = document.getElementById('timelapse');
  let playing = false;
  let timer;

  function setPlaying(value) {
    playing = value;
    playButton.classList.toggle('playing', value);
    playButton.title = value ? 'Zeitraffer pausieren' : 'Zeitraffer abspielen';
    playButton.setAttribute('aria-label', playButton.title);
    document.getElementById('viewer-stamp')?.setAttribute('aria-live', value ? 'off' : 'polite');
  }

  function pause() {
    if (!playing) return;
    clearTimeout(timer);
    ++frameRequest;
    selectThumb(displayedIndex);
    setPlaying(false);
  }

  async function playFrame(index) {
    selectThumb(index);
    const thumb = thumbs[index];
    const offset = thumb.getBoundingClientRect().left - filmstrip.getBoundingClientRect().left;
    filmstrip.scrollLeft += offset + (thumb.offsetWidth - filmstrip.clientWidth) / 2;
    const pending = showFrame(index);
    const request = frameRequest;
    await pending;
    if (!playing || request !== frameRequest) return;
    if (index === 0) return pause();
    // Only advance after decoding, even on a slow connection.
    timer = setTimeout(() => playFrame(index - 1), 300);
  }

  playButton?.addEventListener('click', () => {
    if (playing) return pause();
    setPlaying(true);
    playFrame(activeIndex > 0 ? activeIndex : thumbs.length - 1);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });

  function setActive(index) {
    if (index < 0 || index >= thumbs.length) return;
    pause();
    selectThumb(index);
    showFrame(index);
    const thumb = thumbs[index];
    thumb.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  thumbs.forEach((thumb) => {
    thumb.addEventListener('click', () => {
      setActive(Number(thumb.dataset.index));
    });
  });

  if (scrubber) {
    scrubber.addEventListener('pointerdown', pause);
    scrubber.addEventListener('input', () => {
      setActive(Number(scrubber.value));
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
        liveSrc = `${data.live.url || mainImage.dataset.liveUrl}?t=${Date.now()}`;
        liveThumb.querySelector('img').src = liveSrc;
        if (!playing && thumbs[activeIndex] === liveThumb) showFrame(activeIndex);
      }
    } catch (_) {
      // Keep last known frame if refresh fails.
    }
  }

  setInterval(refreshLive, refreshMs);
  setTimeout(refreshLive, 30_000);
  updateScrubFill(0);
})();
