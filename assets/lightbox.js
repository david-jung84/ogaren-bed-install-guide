/* Full-screen viewer for approved drawings already shown on this guide. */
(() => {
  const original = document.getElementById('lightbox');
  if (!original) return;
  const triggers = document.querySelectorAll('.step-img, .ref-grid figure img');
  // Older embedded browsers can open the original drawing in their own image viewer.
  if (typeof document.createElement('dialog').showModal !== 'function') {
    for (const drawing of triggers) {
      const link = document.createElement('a');
      link.href = drawing.currentSrc || drawing.src;
      link.setAttribute('aria-label', (drawing.alt || '도면') + ' 크게 보기');
      drawing.replaceWith(link);
      link.append(drawing);
    }
    return;
  }

  // The modal top layer provides keyboard focus containment and background inertness.
  const dialog = document.createElement('dialog');
  dialog.id = original.id;
  dialog.className = original.className;
  dialog.setAttribute('aria-label', '도면 보기');
  const stage = original.querySelector('.lightbox-stage');
  const image = original.querySelector('#lightbox-img');
  const closeButton = original.querySelector('.lightbox-close');
  const header = document.createElement('header');
  const title = document.createElement('strong');
  title.setAttribute('aria-live', 'polite');
  closeButton.textContent = '닫기';
  header.append(title, closeButton);

  const controls = document.createElement('div');
  controls.className = 'drawing-controls';
  function button(text, action) {
    const node = document.createElement('button');
    node.type = 'button';
    node.textContent = text;
    node.addEventListener('click', action);
    controls.append(node);
    return node;
  }
  const previous = button('이전', () => turn(-1));
  const zoomOut = button('축소', () => zoomCenter(1 / 1.5));
  const zoomIn = button('확대', () => zoomCenter(1.5));
  const next = button('다음', () => turn(1));
  previous.setAttribute('aria-label', '이전 그림');
  next.setAttribute('aria-label', '다음 그림');
  dialog.append(header, stage, controls);
  original.replaceWith(dialog);

  let drawings = [];
  let index = 0;
  let opener = null;
  let previousOverflow = '';
  let scale = 1, x = 0, y = 0;
  const maxScale = 6;
  function position() {
    const maxX = Math.max(0, (image.offsetWidth * scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (image.offsetHeight * scale - stage.clientHeight) / 2);
    x = Math.min(maxX, Math.max(-maxX, x));
    y = Math.min(maxY, Math.max(-maxY, y));
    image.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
    dialog.classList.toggle('zoomed', scale > 1);
    zoomOut.disabled = scale <= 1;
    zoomIn.disabled = scale >= maxScale;
  }
  function zoomAt(cx, cy, factor) {
    const rect = image.getBoundingClientRect();
    const oldScale = scale;
    scale = Math.min(maxScale, Math.max(1, scale * factor));
    x += (cx - rect.left - rect.width / 2) * (1 - scale / oldScale);
    y += (cy - rect.top - rect.height / 2) * (1 - scale / oldScale);
    position();
  }
  function zoomCenter(factor) {
    const rect = stage.getBoundingClientRect();
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor);
  }

  function showDrawing() {
    const drawing = drawings[index];
    const grid = drawing.closest('.ref-grid');
    const heading = grid
      ? grid.closest('section')?.querySelector('h2')
      : drawing.closest('li.step')?.querySelector('h4, h3');
    const label = heading?.textContent.trim() || drawing.alt || '도면';
    const edition = drawing.closest('[data-drawing-edition]')?.dataset.drawingEdition;
    const progress = grid ? (index + 1) + ' / ' + drawings.length + '쪽' : '그림 ' + (index + 1) + ' / ' + drawings.length;
    title.textContent = (edition ? edition + ' | ' : '') + label + ' (' + progress + ')';
    image.alt = drawing.alt || label;
    image.src = drawing.currentSrc || drawing.src;
    scale = 1;
    x = y = 0;
    lastTap = null;
    position();
    previous.hidden = next.hidden = drawings.length === 1;
    previous.disabled = index === 0;
    next.disabled = index === drawings.length - 1;
  }
  function turn(direction) {
    const target = index + direction;
    if (target < 0 || target >= drawings.length) return;
    index = target;
    showDrawing();
  }

  for (const drawing of triggers) {
    const trigger = drawing.closest('figure') || drawing;
    trigger.tabIndex = 0;
    trigger.setAttribute('role', 'button');
    trigger.setAttribute('aria-label', (drawing.alt || '도면') + ' 크게 보기');
    trigger.setAttribute('aria-haspopup', 'dialog');
    function open() {
      const group = drawing.closest('.ref-grid, li.step');
      drawings = group ? [...group.querySelectorAll('.step-img, figure img')] : [drawing];
      index = drawings.indexOf(drawing);
      opener = trigger;
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      dialog.classList.add('show');
      dialog.showModal();
      showDrawing();
      closeButton.focus();
    }
    trigger.addEventListener('click', open);
    trigger.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
  }
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    dialog.classList.remove('show');
    pointers.clear();
    lastTap = null;
    document.body.style.overflow = previousOverflow;
    image.removeAttribute('src');
    opener?.focus({preventScroll: true});
  });
  dialog.addEventListener('keydown', event => {
    switch (event.key) {
      case 'ArrowLeft': turn(-1); break;
      case 'ArrowRight': turn(1); break;
      case '+': case '=': zoomCenter(1.5); break;
      case '-': zoomCenter(1 / 1.5); break;
      case '0': zoomCenter(1 / scale); break;
      default: return;
    }
    event.preventDefault();
  });

  const pointers = new Map();
  let lastTap = null;
  function midpoint(a, b) { return {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2}; }
  function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    stage.setPointerCapture(event.pointerId);
    const point = {x: event.clientX, y: event.clientY};
    pointers.set(event.pointerId, {...point, start: point, tap: true, onImage: event.target === image});
    if (pointers.size > 1) {
      for (const p of pointers.values()) p.tap = false;
      lastTap = null;
    }
  });
  stage.addEventListener('pointermove', event => {
    const p = pointers.get(event.pointerId);
    if (!p) return;
    const old = {x: p.x, y: p.y};
    p.x = event.clientX;
    p.y = event.clientY;
    if (distance(p, p.start) > 6) p.tap = false;
    if (pointers.size === 2) {
      const other = [...pointers.values()].find(item => item !== p);
      const oldSpan = distance(old, other);
      if (oldSpan > 1) {
        const oldCenter = midpoint(old, other);
        const center = midpoint(p, other);
        zoomAt(oldCenter.x, oldCenter.y, distance(p, other) / oldSpan);
        x += center.x - oldCenter.x;
        y += center.y - oldCenter.y;
      }
    } else if (pointers.size === 1 && scale > 1) {
      x += p.x - old.x;
      y += p.y - old.y;
    }
    position();
  });
  stage.addEventListener('pointerup', event => {
    const p = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    if (!p?.tap || pointers.size) return;
    if (!p.onImage) { dialog.close(); return; }
    const now = Date.now();
    if (lastTap && now - lastTap.time < 350 && distance(p, lastTap) < 32) {
      zoomAt(p.x, p.y, scale > 1 ? 1 / scale : 2.5);
      lastTap = null;
    } else {
      lastTap = {x: p.x, y: p.y, time: now};
    }
  });
  stage.addEventListener('lostpointercapture', event => pointers.delete(event.pointerId));
  stage.addEventListener('pointercancel', event => pointers.delete(event.pointerId));
  stage.addEventListener('wheel', event => {
    event.preventDefault();
    zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.15 : 1 / 1.15);
  }, {passive: false});
  window.addEventListener('resize', () => { if (dialog.open) position(); });
})();
