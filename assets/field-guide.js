/* Enhance the existing pages. Every original guide also works without JS. */
(() => {
  const badge = document.querySelector('.dx-cert-badge');
  const footer = document.querySelector('footer .footer-inner, footer');
  if (badge && footer) footer.append(badge);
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
            section.querySelector('h2')?.firstChild?.textContent].filter(Boolean).join(' '));
          // The "new" shelf repeats cards in the permanent product sections.
          const show = !words.length || ((section.id !== 'new' || !catalogUrls.has(card.href)) && !seen.has(card.href) &&
            words.every(word => text.includes(word)));
          card.hidden = !show;
          if (show) { visible++; seen.add(card.href); }
        }
        const count = section.querySelector('.section-title .badge');
        if (count) count.textContent = String(visible);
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
  const guideTitle = document.querySelector('h1.guide-title');
  const slug = location.pathname.split('/').pop().replace(/\.html$/, '');
  const drawingChecks = body.querySelector('.drawing-checks');
  if (drawingChecks) {
    for (const gallery of body.querySelectorAll('.ref-gallery')) {
      if (!gallery.contains(drawingChecks)) {
        const check = drawingChecks.cloneNode(true);
        if (gallery.closest('#archive')) {
          check.querySelector('strong').textContent = '이전 판본 / 신규 레일 체결 보류';
        }
        gallery.querySelector('h2')?.after(check);
      }
    }
  }

  // Reuse this guide's own warnings and parts lists, including on text-only models.
  const prep = document.createElement('section');
  prep.className = 'field-start';
  prep.setAttribute('aria-labelledby', 'field-start-title');
  const startTitle = document.createElement('h2');
  startTitle.id = 'field-start-title';
  startTitle.textContent = '설치 전 확인';
  const instruction = document.createElement('p');
  instruction.textContent = '주문서의 제품명과 옵션을 포장 표시와 맞춰 주세요. 받은 부품이 도면과 다르면 조립을 멈추고 담당자에게 확인하세요.';
  prep.append(startTitle, instruction);
  const edition = document.querySelector('.edition-choice');
  if (edition) prep.append(edition);
  if (guideTitle) guideTitle.after(prep);
  else body.before(prep);
  const nav = document.createElement('nav');
  nav.className = 'field-nav';
  nav.id = 'field-guide-nav';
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
    const prefix = element.closest('#archive') ? '이전 자료 / ' : isStep ? '　↳ ' : '';
    option(prefix + title.trim(), element.id);
  }
  const quick = document.createElement('div');
  quick.className = 'field-shortcuts';
  const addShortcut = (target, label) => {
    if (!target) return;
    const link = document.createElement('a');
    link.href = '#' + target.id;
    link.textContent = label;
    quick.append(link);
  };
  const warning = [...body.querySelectorAll('.callout.danger')].find(item => !item.closest('li.step'));
  if (warning) {
    warning.id ||= 'field-first-warning';
    warning.classList.add('field-target');
    const title = warning.querySelector('.callout-title')?.textContent.trim();
    if (title) addShortcut(warning, title);
  }
  const parts = headings.find(h => !h.closest('#archive') && /부품|박스 구성|설치 전 확인/.test(h.textContent));
  if (!edition || parts?.textContent.trim() !== '부품도') addShortcut(parts, parts?.textContent.trim());
  if (quick.childElementCount) prep.append(quick);
  select.addEventListener('change', () => {
    const target = document.getElementById(select.value);
    if (target) {
      const parent = target.closest('details');
      if (parent) parent.open = true;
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
    prep.insertBefore(links, instruction);
  }
  const terms = [
    ['헤드보드', '침대 머리 쪽에 세우는 판'],
    ['풋보드', '침대 발 쪽에 세우는 판'],
    ['측판', '제품의 옆면을 이루는 판'],
    ['보링', '부품을 끼우거나 연결하도록 미리 뚫어 둔 구멍'],
    ['언더레일', '서랍 아래에서 서랍이 움직이도록 받쳐 주는 레일']
  ];
  const guideText = body.textContent;
  const listedTerms = terms.filter(([term]) => guideText.includes(term));
  if (listedTerms.length) {
    const glossary = document.createElement('details');
    glossary.className = 'field-glossary';
    const summary = document.createElement('summary');
    summary.textContent = '이 가이드의 부품 용어';
    const definitions = document.createElement('dl');
    for (const [term, meaning] of listedTerms) {
      const name = document.createElement('dt');
      const definition = document.createElement('dd');
      name.textContent = term;
      definition.textContent = meaning;
      definitions.append(name, definition);
    }
    glossary.append(summary, definitions);
    prep.append(glossary);
  }
  for (const table of body.querySelectorAll('table')) {
    const wrap = document.createElement('div');
    wrap.className = 'field-table';
    wrap.setAttribute('role', 'region');
    const heading = headings.filter(h => h.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
    if (heading) wrap.setAttribute('aria-labelledby', heading.id);
    else wrap.setAttribute('aria-label', '설치 정보 표');
    table.before(wrap);
    wrap.append(table);
    const hint = document.createElement('small');
    hint.className = 'field-table-hint';
    hint.textContent = '표를 옆으로 밀어 나머지 열을 확인하세요.';
    hint.hidden = true;
    wrap.before(hint);
    const measure = () => {
      const wide = wrap.scrollWidth > wrap.clientWidth + 1;
      hint.hidden = !wide;
      if (wide) wrap.tabIndex = 0;
      else wrap.removeAttribute('tabindex');
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(wrap);
      observer.observe(table);
    }
  }
  body.before(nav);
  function revealArchive() {
    const target = document.getElementById(location.hash.slice(1));
    const archive = target?.closest('details#archive');
    if (archive) {
      archive.open = true;
      target.scrollIntoView({block:'start'});
    }
  }
  revealArchive();
  window.addEventListener('hashchange', revealArchive);
})();
