/* التحكم في صفحة الدرس داخل إطار (iframe) — الصفحة نفسها بخطها وتشكيلها وألوانها، بلا تغيير في نصوصها.
   ExamFrame.attach(iframe, {exam:true, onSingle(g), onDouble(g)}) → يعيد وعدًا بكائن التحكم بعد تحميل الدرس. */
(function () {
  "use strict";
  const CSS = `
  html{-webkit-text-size-adjust:100%}
  #ctl, #side, #nav, .nav, #hint{display:none !important}
  .g{touch-action:manipulation; -webkit-user-select:none; user-select:none; -webkit-touch-callout:none; cursor:pointer}
  .g.mk{border-color:#8b4513 !important}   /* لون واحد (بني) يُرى على كل المربعات؛ إطار المربع نفسه فقط، لا يقترب من الحرف ولا الحركات */
  body.exam-only{background:#fff !important}
  body.exam-only *{visibility:hidden !important}
  body.exam-only .g.only, body.exam-only .g.only *{visibility:visible !important}
  body.exam-only .g.only img.bk.s{display:none !important}
  body.exam-only .g.only{position:fixed !important; left:3vw !important; right:3vw !important; top:6vh !important; bottom:6vh !important;
     width:auto !important; height:auto !important; margin:0 !important; z-index:9999 !important; display:flex !important;
     align-items:center !important; justify-content:center !important; background:#fff !important; border:0 !important;
     box-shadow:none !important; transform:none !important; grid-column:auto !important; overflow:visible !important}
  body.exam-only .g.only > span{white-space:nowrap !important; transform:none !important; position:relative !important; overflow:visible !important}
  body.exam-only .g.only .tag, body.exam-only .g.only .nm{display:none !important}
  .g.pick{outline:5px dashed #2a6fd8 !important; outline-offset:-3px}
  /* عدة كلمات معًا على شاشة الطالب */
  body.exam-many{background:#fff !important}
  body.exam-many::before, body.exam-many::after{display:none !important}
  body.exam-many #top, body.exam-many #side, body.exam-many #ctl{display:none !important}
  body.exam-many #index > *:not(.many){display:none !important}
  body.exam-many #index{position:fixed !important; inset:3vh 3vw !important; width:auto !important; height:auto !important; margin:0 !important; overflow:hidden !important;
     display:grid !important; gap:2.2vh 2vw !important; grid-auto-flow:row !important; padding:0 !important; background:#fff !important}
  body.exam-many .g.many{grid-column:auto !important; grid-row:auto !important; margin:0 !important; overflow:hidden !important; display:flex !important; align-items:center !important; justify-content:center !important}
  body.exam-many .g.many.mk{box-shadow:none !important}
  body.exam-many .g.many .tag, body.exam-many .g.many .nm{display:none !important}
  body.exam-many .g.many img.bk.s{display:none !important}
  body.exam-many .g.many > span{white-space:nowrap !important; position:relative !important; overflow:visible !important}
  body.exam-only::before, body.exam-only::after, body.exam-only #page::before, body.exam-only #page::after{display:none !important}
  `;
  /* يعمل داخل صفحة الدرس (يرى cards و __BAKED__) */
  const INJECT = `(function(){
    if (window.__exam) return; const ex = window.__exam = {};
    const C = () => (typeof cards !== 'undefined' ? cards : []);
    ex.count = () => C().length;
    ex.tag = () => C().forEach((c, g) => { if (c) c.dataset.g = g; });
    /* هل ما في المربع أسود في الغالب؟ (نص: لون كل حرف؛ صورة مخبوزة: ألوان نقاطها) */
    const dark = (r, g, b) => Math.max(r, g, b) < 90;
    function isInk(c) {
      if (c.dataset.ink !== undefined) return c.dataset.ink === '1';
      let k = 0, n = 0;
      const ims = c.querySelectorAll('img.bk.n');
      if (ims.length) {
        let ready = true;
        ims.forEach(im => { if (!im.complete || !im.naturalWidth) { ready = false; return; }
          const w = 80, h = Math.max(1, Math.round(80 * im.naturalHeight / im.naturalWidth)), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          const x = cv.getContext('2d'); x.drawImage(im, 0, 0, w, h); let d; try { d = x.getImageData(0, 0, w, h).data; } catch (e) { return; }
          for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 120) { n++; if (dark(d[i], d[i + 1], d[i + 2])) k++; } });
        if (!ready) { ims.forEach(im => im.addEventListener('load', () => { delete c.dataset.ink; if (c.classList.contains('mk')) c.classList.toggle('mk-ink', isInk(c)); }, { once: true })); return false; }
      } else {
        /* إن كانت للحروف طبقة ملوّنة فوق طبقة الحركات (L1)، فلون الحروف منها */
        /* طبقات الكلمة: طبقة fM للحركات فقط فلا تُحسب؛ وإن بقيت طبقتان فالعليا (L1) هي التي تُرى حروفها */
        const Ls = [...c.querySelectorAll('.L0, .L1')].filter(e => !e.classList.contains('fM'));
        const roots = !Ls.length ? [c] : Ls.some(e => e.classList.contains('L1')) ? Ls.filter(e => e.classList.contains('L1')) : Ls;
        for (const R of roots) { const w = document.createTreeWalker(R, NodeFilter.SHOW_TEXT); let t;
        while ((t = w.nextNode())) { const s = t.nodeValue.replace(/[\\s\\u064B-\\u065F\\u0670\\u06D6-\\u06ED]/g, ''); if (!s) continue; const el = t.parentElement; if (!el || el.closest('.nm,.tag')) continue;
          const m = (getComputedStyle(el).color.match(/[\\d.]+/g) || []).map(Number); if (m.length >= 4 && m[3] === 0) continue;
          n += s.length; if (m.length >= 3 && dark(m[0], m[1], m[2])) k += s.length; } }
      }
      const r = n > 0 && k / n >= 0.6; c.dataset.ink = r ? '1' : '0'; return r;
    }
    const markOn = (c, on) => { c.classList.toggle('mk', !!on); };
    ex.setMarks = arr => { document.querySelectorAll('.g.mk').forEach(c => c.classList.remove('mk', 'mk-ink')); arr.forEach(g => { const c = C()[g]; if (c) markOn(c, true); }); };
    ex.mark = (g, on) => { const c = C()[g]; if (c) markOn(c, on); };
    ex.reveal = g => { const c = C()[g]; if (c) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
    ex.clearSel = () => document.querySelectorAll('.g.sel').forEach(c => c.classList.remove('sel'));
    ex.scrollTo = y => { const i = document.getElementById('index'); if (i) i.scrollTop = y || 0; };
    ex.scrollY = () => { const i = document.getElementById('index'); return i ? i.scrollTop : 0; };
    ex.text = g => { const c = C()[g]; if (!c) return ''; const B = window.__BAKED__; return (c.textContent || '').trim(); };
    let onlyG = -1;
    function fitOnly() {
      if (onlyG < 0) return; const c = C()[onlyG]; if (!c) return;
      const W = c.clientWidth * 0.94, H = c.clientHeight * 0.9; const sp = c.querySelector(':scope > span') || c;
      const B = window.__BAKED__ && window.__BAKED__[onlyG];
      if (B && c.querySelector('img.bk.n')) {
        const h = Math.min(H * 0.62, W * B.h / B.w);
        c.querySelectorAll('img.bk.n').forEach(im => { im.style.setProperty('height', h + 'px', 'important'); im.style.setProperty('width', 'auto', 'important'); im.style.setProperty('max-width', 'none', 'important'); im.style.setProperty('display', 'block', 'important'); });
        return;
      }
      // نص: الحجم يأتي من المتغير --fit على المربع (ومعه إزاحة --dy)، فنكبّرهما معًا ثم نصغّر حتى تتسع الكلمة
      const cs = getComputedStyle(c), fit0 = parseFloat(cs.getPropertyValue('--fit')) || parseFloat(getComputedStyle(sp).fontSize) || 40, dy0 = parseFloat(cs.getPropertyValue('--dy')) || 0;
      let f = Math.min(H * 0.6, 460);
      const setF = v => { c.style.setProperty('--fit', v + 'px'); c.style.setProperty('--dy', (dy0 * v / fit0) + 'px'); sp.style.setProperty('font-size', v + 'px', 'important'); };
      setF(f);
      const m = sp.querySelector('.lt') || sp.firstElementChild || sp;   // the word itself (inline), not the full-width box
      for (let i = 0; i < 70; i++) { const r = m.getBoundingClientRect(); if (r.width <= W && r.height <= H) break; f *= 0.93; setF(f); }
    }
    /* تكبير كلمة داخل مربعها (نص: عبر --fit؛ صور مخبوزة: الارتفاع) */
    function fitCard(c, g, hFrac) {
      const W = c.clientWidth * 0.92, H = c.clientHeight * 0.86, sp = c.querySelector(':scope > span') || c;
      const B = window.__BAKED__ && window.__BAKED__[g];
      if (B && c.querySelector('img.bk.n')) { const h = Math.min(H * (hFrac || 0.62), W * B.h / B.w);
        c.querySelectorAll('img.bk.n').forEach(im => { im.style.setProperty('height', h + 'px', 'important'); im.style.setProperty('width', 'auto', 'important'); im.style.setProperty('max-width', 'none', 'important'); im.style.setProperty('display', 'block', 'important'); }); return; }
      const cs = getComputedStyle(c), fit0 = parseFloat(cs.getPropertyValue('--fit')) || parseFloat(getComputedStyle(sp).fontSize) || 40, dy0 = parseFloat(cs.getPropertyValue('--dy')) || 0;
      let f = Math.min(H * 0.62, 460);
      const setF = v => { c.style.setProperty('--fit', v + 'px'); c.style.setProperty('--dy', (dy0 * v / fit0) + 'px'); sp.style.setProperty('font-size', v + 'px', 'important'); };
      setF(f); const m = sp.querySelector('.lt') || sp.firstElementChild || sp;
      for (let i = 0; i < 70; i++) { const r = m.getBoundingClientRect(); if (r.width <= W && r.height <= H) break; f *= 0.93; setF(f); }
    }
    const keep = el => { if (el && el.dataset.keepStyle === undefined) el.dataset.keepStyle = el.getAttribute('style') || ''; };
    const restore = el => { if (el && el.dataset.keepStyle !== undefined) { el.setAttribute('style', el.dataset.keepStyle); delete el.dataset.keepStyle; if (!el.getAttribute('style')) el.removeAttribute('style'); } };
    let many = [];
    function fitMany() {
      if (!many.length) return; const ix = document.getElementById('index');
      const B = window.__BAKED__; const txt = many.map(g => (B && B[g] && B[g].w) ? B[g].w / B[g].h * 3 : (C()[g] && C()[g].textContent || '').trim().length), longest = Math.max(...txt);   // صور مخبوزة: الطول من نسبة الصورة
      const n = many.length, aspect = innerWidth / innerHeight;
      let cols = longest > 14 ? (aspect > 1.4 && n > 3 ? 2 : 1) : longest > 6 ? Math.min(n, aspect > 1 ? 3 : 2) : Math.min(n, aspect > 1 ? 4 : 2);
      cols = Math.max(1, Math.min(cols, n)); const rows = Math.ceil(n / cols);
      ix.style.setProperty('grid-template-columns', 'repeat(' + cols + ', minmax(0,1fr))', 'important');
      ix.style.setProperty('grid-template-rows', 'repeat(' + rows + ', minmax(0,1fr))', 'important');
      requestAnimationFrame(() => many.forEach(g => { const c = C()[g]; if (c) fitCard(c, g, 0.7); }));
    }
    ex.showMany = arr => {
      ex.hideOnly(); ex.hideMany(); unfit(); many = arr.filter(g => C()[g]); if (!many.length) { refit(); return; }
      const ix = document.getElementById('index'); keep(ix);
      many.forEach(g => { const c = C()[g]; keep(c); const sp = c.querySelector(':scope > span'); keep(sp); c.querySelectorAll('img.bk').forEach(keep); c.classList.add('many'); });
      // ترتيب الكلمات كما اختارها الممتحن
      many.forEach((g, i) => C()[g].style.setProperty('order', i));
      document.body.classList.add('exam-many'); fitMany(); setTimeout(fitMany, 150);
    };
    ex.hideMany = () => {
      if (!many.length) return; const ix = document.getElementById('index');
      many.forEach(g => { const c = C()[g]; if (!c) return; c.classList.remove('many'); restore(c); restore(c.querySelector(':scope > span')); c.querySelectorAll('img.bk').forEach(restore); });
      many = []; document.body.classList.remove('exam-many'); restore(ix); dispatchEvent(new Event('resize'));
    };
    ex.setPicks = arr => { document.querySelectorAll('.g.pick').forEach(c => c.classList.remove('pick')); arr.forEach(g => { const c = C()[g]; if (c) c.classList.add('pick'); }); };
    /* شاشة الطالب: الدرس كله على الشاشة إذا كان التصغير معقولًا، بتصغير متناسب للمربعات والحروف معًا
       (فلا يخرج الحرف ولا حركته من مربعه). وإن كان الدرس أطول من ذلك بكثير يبقى بحجمه
       ويتبع موضع تمرير الممتحن. */
    let full = false, fitted = false;
    const IX = () => document.getElementById('index');
    const isScroll = () => typeof CFG !== 'undefined' && CFG.scroll;
    const MIN_SCALE = 0.5;
    function unfit() { const ix = IX(); if (!fitted || !ix) return; fitted = false;
      ['height', 'max-height', 'flex', 'overflow', 'transform', 'transform-origin'].forEach(k => ix.style.removeProperty(k));
      document.body.style.removeProperty('overflow'); }
    function refit() {
      unfit(); const ix = IX();
      if (!full || !ix || onlyG >= 0 || many.length || !isScroll()) return;
      const sh = ix.scrollHeight, ch = ix.clientHeight; if (!ch || sh <= ch + 2) return;
      const sc = ch / sh; ex.scale = sc; if (sc < MIN_SCALE) return;      // طويل جدًا: يبقى بحجمه ويتبع الممتحن
      ix.style.setProperty('height', sh + 'px', 'important'); ix.style.setProperty('max-height', 'none', 'important'); ix.style.setProperty('flex', 'none', 'important');
      ix.style.setProperty('overflow', 'visible', 'important'); ix.style.setProperty('transform', 'scale(' + sc + ')', 'important'); ix.style.setProperty('transform-origin', 'top center', 'important');
      document.body.style.setProperty('overflow', 'hidden', 'important'); fitted = true;
    }
    ex.fullView = on => { full = !!on; refit(); };
    ex.fitted = () => fitted;
    addEventListener('resize', () => setTimeout(refit, 80));
    /* موضع التمرير: أول مربع ظاهر في أعلى الدرس */
    ex.topG = () => { const ix = IX(); if (!ix || !isScroll()) return -1; const t = ix.getBoundingClientRect().top; const cs = C();
      for (let g = 0; g < cs.length; g++) { const c = cs[g]; if (!c) continue; const r = c.getBoundingClientRect(); if (r.height && r.bottom > t + 4) return g; } return -1; };
    ex.toTop = g => { const ix = IX(), c = C()[g]; if (!ix || !c || fitted) return; const d = c.getBoundingClientRect().top - ix.getBoundingClientRect().top - 6; ix.scrollTo({ top: ix.scrollTop + d, behavior: 'smooth' }); };
    ex.onScroll = fn => { const ix = IX(); if (!ix) return; let t = null; ix.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => fn(ex.topG()), 200); }, { passive: true }); };
    addEventListener('resize', () => setTimeout(fitMany, 60));
    ex.showOnly = g => { ex.hideOnly(); ex.hideMany(); unfit(); const c = C()[g]; if (!c) return false; onlyG = g; c.dataset.keepStyle = c.getAttribute('style') || ''; const sp = c.querySelector(':scope > span'); if (sp) sp.dataset.keepStyle = sp.getAttribute('style') || '';
      c.querySelectorAll('img.bk').forEach(im => im.dataset.keepStyle = im.getAttribute('style') || '');
      c.classList.add('only'); document.body.classList.add('exam-only'); requestAnimationFrame(fitOnly); setTimeout(fitOnly, 120); return true; };
    ex.hideOnly = () => { if (onlyG < 0) return; const c = C()[onlyG]; onlyG = -1; document.body.classList.remove('exam-only'); if (!c) return; c.classList.remove('only');
      const rs = el => { if (el && el.dataset.keepStyle !== undefined) { el.setAttribute('style', el.dataset.keepStyle); delete el.dataset.keepStyle; if (!el.getAttribute('style')) el.removeAttribute('style'); } };
      rs(c); rs(c.querySelector(':scope > span')); c.querySelectorAll('img.bk').forEach(rs); dispatchEvent(new Event('resize')); };
    addEventListener('resize', () => setTimeout(fitOnly, 60));
    ex.tag();
  })();`;

  function attach(iframe, opts) {
    opts = opts || {};
    return new Promise((resolve, reject) => {
      const done = () => {
        let w, d;
        try { w = iframe.contentWindow; d = iframe.contentDocument; } catch (e) { return reject(e); }
        if (!d || !d.body) return reject(new Error("تعذّر فتح الدرس"));
        const st = d.createElement("style"); st.textContent = CSS; d.head.appendChild(st);
        const sc = d.createElement("script"); sc.textContent = INJECT; d.body.appendChild(sc);
        // أزرار الصفحة تختفي في الاختبار: يُعاد حساب حجم العنوان بعد إخفائها حتى يأخذ مكانها
        [0, 200, 800].forEach(ms => setTimeout(() => { try { w.dispatchEvent(new w.Event("resize")); } catch (e) {} }, ms));
        try { w.sessionStorage.setItem("tahajji-sound", "off"); } catch (e) {}
        const ex = w.__exam;
        if (!ex) return reject(new Error("تعذّر تجهيز الدرس"));
        // نمنع تصرّف الدرس الأصلي (الصوت والتحديد والاختصارات) ونأخذ النقر والضغطتين بأنفسنا
        let pend = null;
        const TAP = 320;
        d.addEventListener("click", e => {
          const c = e.target.closest && e.target.closest(".g");
          e.stopPropagation(); e.preventDefault();
          if (!c || !opts.exam || c.dataset.g === undefined) return;
          const g = +c.dataset.g;
          if (pend && pend.g === g) { clearTimeout(pend.t); pend = null; opts.onDouble && opts.onDouble(g); return; }
          if (pend) { clearTimeout(pend.t); const p = pend; pend = null; opts.onSingle && opts.onSingle(p.g); }
          pend = { g, t: setTimeout(() => { pend = null; opts.onSingle && opts.onSingle(g); }, TAP) };
        }, true);
        ["dblclick", "pointerdown", "mousedown", "touchstart", "touchend", "keydown", "keyup"].forEach(t =>
          d.addEventListener(t, e => { if (t === "touchend" && e.cancelable && e.target.closest && e.target.closest(".g")) { /* لا تكبير بالضغطتين */ }
            if (t === "keydown" || t === "keyup" || t === "dblclick") { e.stopPropagation(); if (t === "dblclick") e.preventDefault(); return; }
            if (e.target.closest && e.target.closest(".g")) e.stopPropagation(); }, true));
        // آيباد: منع تكبير الصفحة بالضغطتين
        let lastEnd = 0;
        d.addEventListener("touchend", e => { const now = Date.now(); if (now - lastEnd < 350 && e.cancelable) { e.preventDefault(); const c = e.target.closest && e.target.closest(".g"); if (c) c.click(); } lastEnd = now; }, { capture: true, passive: false });
        try { w.__exam.clearSel(); } catch (e) {}
        resolve(ex);
      };
      const ready = () => {
        // ننتظر حتى تُبنى المربعات (وصورها في الدروس 15–17)
        let n = 0; const tick = () => {
          let ok = false; try { ok = iframe.contentDocument.querySelectorAll(".g").length > 0; } catch (e) {}
          if (ok || ++n > 100) setTimeout(done, 150); else setTimeout(tick, 60);
        }; tick();
      };
      iframe.addEventListener("load", ready, { once: true });
    });
  }
  window.ExamFrame = { attach };
})();
