(() => {
  const sections = document.querySelectorAll('.section, .gallery-grid');
  if (!sections.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  sections.forEach((el) => el.classList.add('reveal'));

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: '0px 0px -8% 0px' }
  );

  sections.forEach((el) => observer.observe(el));
})();
