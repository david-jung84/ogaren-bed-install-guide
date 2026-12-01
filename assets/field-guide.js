/* Enhance the existing pages. Every original guide also works without JS. */
(() => {
  const search = document.querySelector('#search');
  if (search) {
    const status = document.createElement('p');
    status.className = 'field-results';
    status.setAttribute('role', 'status');
    search.setAttribute('aria-label', '제품명 또는 옵션 검색');
    search.closest('.hero-search').after(status);
    const sections = [...document.querySelectorAll('.section')];
    const catalogUrls = new Set(sections.filter(s => s.id !== 'new')
      .flatMap(s => [...s.querySelectorAll('.card')].map(card => card.href)));
    const normalize = value => value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    function filter() {
      const words = search.value.trim().split(/\s+/).map(normalize).filter(Boolean);
      const seen = new Set();
      for (const section of sections) {
        let visible = 0;
        for (const card of section.querySelectorAll('.card')) {
          const image = card.querySelector('img');
          const text = normalize([card.dataset.search, card.textContent, image?.alt,
            section.querySelector('h2')?.textContent].filter(Boolean).join(' '));
          // The "new" shelf repeats cards in the permanent product sections.
          const show = !words.length || ((section.id !== 'new' || !catalogUrls.has(card.href)) && !seen.has(card.href) &&
            words.every(word => text.includes(word)));
          card.hidden = !show;
          if (show) { visible++; seen.add(card.href); }
        }
        section.hidden = visible === 0;
      }
      status.textContent = !words.length ? '' : seen.size ? '검색 결과 ' + seen.size + '개' :
        '일치하는 제품이 없습니다. 제품명이나 옵션을 짧게 입력해 주세요.';
    }
    search.addEventListener('input', filter);
    filter();
    return;
  }

  const body = document.querySelector('main');
  if (!body) return;
  // One drawing may show several operations. Show its real printed-page
  // reference without presenting a full sheet as an independently verified crop.
  const references = new Map();
  for (const img of body.querySelectorAll('li.step img.step-img')) {
    const step = img.closest('li.step');
    const key = img.getAttribute('src');
    if (!references.has(key)) references.set(key, new Set());
    references.get(key).add(step);
  }
  for (const step of body.querySelectorAll('li.step')) {
    const images = [...step.querySelectorAll('img.step-img')];
    const pages = new Set();
    let shared = false;
    for (const img of images) {
      const src = img.getAttribute('src');
      const ref = src.match(/(?:^|\/)page-(\d+)(?:-[LR])?\.(?:jpe?g|png)$/i);
      if (ref) pages.add(String(Number(ref[1])));
      if (references.get(src)?.size > 1) shared = true;
    }
    if (!pages.size && !shared) continue;
    const note = document.createElement('small');
    note.className = 'field-sheet';
    note.textContent = [pages.size ? '도면 ' + [...pages].join(', ') + '쪽' : '참고 도면',
      shared ? '여러 단계가 함께 쓰는 그림입니다.' : ''].filter(Boolean).join(' / ');
    const last = images[images.length - 1];
    (last.closest('.step-img-pair') || last).after(note);
  }
  const headings = [...body.querySelectorAll('h2')];
  if (!headings.length) return;
  const nav = document.createElement('nav');
  nav.className = 'field-nav';
  nav.setAttribute('aria-label', '현장 가이드 바로가기');
  const select = document.createElement('select');
  select.setAttribute('aria-label', '도면과 설치 단계 바로가기');
  const option = (label, value) => select.add(new Option(label, value));
  option('도면과 설치 단계 바로가기', '');
  for (const element of body.querySelectorAll('h2, li.step')) {
    const isStep = element.matches('li.step');
    const title = isStep ? element.querySelector('h4,h3')?.textContent : element.textContent;
    if (!title?.trim()) continue;
    element.id ||= 'field-section-' + select.options.length;
    element.classList.add('field-target');
    option((isStep ? '　↳ ' : '') + title.trim(), element.id);
  }
  select.addEventListener('change', () => {
    const target = document.getElementById(select.value);
    if (target) {
      target.setAttribute('tabindex', '-1');
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'start'});
    }
    select.selectedIndex = 0;
  });
  nav.append(select);
  const variants = [
    [['lundvik','룬드빅 기본'], ['lundvik-low','로우'], ['lundvik-sliding','슬라이딩']],
    [['mori-daybed','모리 데이베드'], ['mori-family','모리 패밀리베드']]
  ];
  const slug = location.pathname.split('/').pop().replace(/\.html$/, '');
  const family = variants.find(items => items.some(([key]) => key === slug));
  if (family) {
    const links = document.createElement('div');
    links.className = 'field-variants';
    for (const [key, label] of family) {
      const a = document.createElement('a');
      a.href = key + '.html'; a.textContent = label;
      if (key === slug) a.setAttribute('aria-current', 'page');
      links.append(a);
    }
    nav.append(links);
  }
  body.before(nav);
})();
