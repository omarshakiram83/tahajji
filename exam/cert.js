/* الشهادة: رسم على لوحة (canvas) بمقاس A4 أفقي، ثم ملف PDF من الصورة نفسها.
   النص مأخوذ من الشهادة السابقة للمعهد، والحقول المتغيرة يختارها الممتحن قبل الإصدار.
   لا توقيعات مرسومة؛ الختم صورة الختم الذي أرسله المعهد (stamp.png). */
(function () {
  "use strict";
  const W = 3508, H = 2480;                 // A4 أفقي بدقة 300 نقطة في البوصة
  const BLUE = "#2a2f86", BLUE2 = "#5a5fc4", RED = "#c8102e", INK = "#141414";

  const DEFAULTS = {
    institute: "معهد الداني للقراءات والتجويد والعلوم الشرعية",
    supervision: "تحت إشراف الشيخة هالة علي سرحان، حفظها الله",
    sheikha: "الشيخة الفاضلة هالة علي سرحان",
    dept: "التهجي",
    course: "التهجي",
    managerTitle: "مديرة القسم", managerName: "رشيدة بوركايك",
    directorTitle: "مديرة المعهد", directorName: "هالة علي سرحان",
    teacherName: "", teacherGender: "f",
    teacherTitle: "",                       // فارغ = «المعلم» أو «المعلمة» بحسب الاختيار
    dateLabel: "حُرِّرت في", numberLabel: "رقم الشهادة",
    gradeMins: {}                           // أقل نسبة لكل تقدير، يضبطها المدير؛ فارغة = لا تعبئة تلقائية
  };
  const teacherTitle = d => (d.teacherTitle || "").trim() || (d.teacherGender === "m" ? "المعلم" : "المعلمة");
  /* التقدير من النسبة بحسب الحدود التي ضبطها المدير (لا حدود افتراضية) */
  function gradeFor(pct, mins) {
    pct = Number(pct); if (!mins || isNaN(pct)) return "";
    const list = Object.keys(mins).filter(k => mins[k] !== "" && mins[k] != null && !isNaN(+mins[k])).sort((a, b) => +mins[b] - +mins[a]);
    for (const k of list) if (pct >= +mins[k]) return k;
    return "";
  }
  const GRADES = ["ممتاز", "جيد جدًا", "جيد", "مقبول"];

  function bodyRuns(d) {
    const f = d.gender === "f";
    const t = teacherTitle(d);
    // كل عنصر: [نص, لون]؛ الأحمر للحقول المتغيرة كما في الشهادة السابقة
    return [
      ["تشهد إدارة " + d.institute + " تحت إشراف " + d.sheikha + " قسم " + d.dept + " بأن " + (f ? "الطالبة" : "الطالب"), INK],
      [d.name, RED, true],
      ...(d.country ? [["من", INK], [d.country, RED]] : []),
      ["قد " + (f ? "اجتازت" : "اجتاز") + " دورة " + d.course + " برواية " + d.riwaya + " تحت إشراف " + t, INK],
      [d.teacherName, RED, true],
      ["و" + (f ? "تحصّلت" : "تحصّل") + " على درجة", INK],
      [d.percent + "٪", RED, true],
      ["تقدير", INK],
      [d.grade, RED, true],
      ["في اختبار نهاية الدورة، وإدارة المشروع إذ " + (f ? "تمنحها" : "تمنحه") + " هذه الشهادة " + (f ? "وتوصيها" : "وتوصيه") +
       " بتقوى الله والمحافظة على تعهّد كتابه والعمل به والدعوة إليه.", INK]
    ];
  }

  // كتابة فقرة عربية مضبوطة الطرفين، كلمة كلمة من اليمين، مع ألوان مختلفة للحقول
  function paragraph(ctx, runs, x0, x1, y, lineH, font, boldFont) {
    const words = [];
    runs.forEach(([txt, color, bold]) => String(txt || "").split(/\s+/).filter(Boolean).forEach(w => words.push({ w, color, bold })));
    const space = (() => { ctx.font = font; return ctx.measureText(" ").width * 1.15; })();
    words.forEach(o => { ctx.font = o.bold ? boldFont : font; o.width = ctx.measureText(o.w).width; });
    const lines = []; let line = [], width = 0; const maxW = x1 - x0;
    words.forEach(o => {
      const add = (line.length ? space : 0) + o.width;
      if (line.length && width + add > maxW) { lines.push(line); line = [o]; width = o.width; }
      else { line.push(o); width += add; }
    });
    if (line.length) lines.push(line);
    ctx.textAlign = "right"; ctx.textBaseline = "alphabetic"; ctx.direction = "rtl";
    lines.forEach((ln, i) => {
      const used = ln.reduce((s, o) => s + o.width, 0);
      const last = i === lines.length - 1;
      const gap = (!last && ln.length > 1) ? (maxW - used) / (ln.length - 1) : space;
      let x = last ? x1 - (maxW - (used + space * (ln.length - 1))) / 2 : x1;   // السطر الأخير في الوسط
      ln.forEach(o => { ctx.font = o.bold ? boldFont : font; ctx.fillStyle = o.color; ctx.fillText(o.w, x, y); x -= o.width + gap; });
      y += lineH;
    });
    return y;
  }

  function swoosh(ctx, flip) {
    ctx.save();
    if (flip) { ctx.translate(W, H); ctx.rotate(Math.PI); }
    const bands = [[BLUE, 0, 150], ["#ffffff", 150, 175], [BLUE2, 175, 235], ["#d9dbf5", 235, 262]];
    bands.forEach(([c, a, b]) => {
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(W * 0.62, 0);
      ctx.bezierCurveTo(W * 0.45, 40 + b * 0.35, W * 0.22, 120 + b * 0.55, 0, 260 + b * 1.1);
      ctx.closePath(); ctx.fillStyle = c; ctx.globalAlpha = 1; ctx.fill();
    });
    ctx.restore();
  }

  function loadImg(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("تعذّر تحميل " + src)); im.src = src; }); }

  async function draw(canvas, d) {
    d = Object.assign({}, DEFAULTS, d || {});
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext("2d");
    try { await Promise.all(["700 120px Amiri", "400 120px Amiri", "700 80px 'Noto Kufi Arabic'"].map(f => document.fonts.load(f))); } catch (e) {}
    const [logo, stamp] = await Promise.all([loadImg("logo.png"), loadImg("stamp.png")]);

    // الخلفية
    const bg = ctx.createRadialGradient(W / 2, H / 2, 200, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, "#ffffff"); bg.addColorStop(1, "#eef0f8");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.globalAlpha = 0.06; ctx.drawImage(logo, W / 2 - 800, H / 2 - 760, 1600, 1600); ctx.restore();   // علامة مائية
    swoosh(ctx, false); swoosh(ctx, true);

    // الشعار مع الشريط أعلى اليسار
    const lx = 330, ly = 330, lr = 230;
    ctx.save(); ctx.fillStyle = "#3b2f8f";
    [[-1], [1]].forEach(([s]) => { ctx.beginPath(); ctx.moveTo(lx + s * 40, ly + 120); ctx.lineTo(lx + s * 170, ly + 470); ctx.lineTo(lx + s * 95, ly + 420); ctx.lineTo(lx + s * 70, ly + 500); ctx.lineTo(lx - s * 30, ly + 150); ctx.closePath(); ctx.fill(); });
    ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.arc(lx, ly, lr + 26, 0, Math.PI * 2); ctx.fillStyle = "#c9a227"; ctx.fill();
    ctx.beginPath(); ctx.arc(lx, ly, lr + 8, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.beginPath(); ctx.arc(lx, ly, lr, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(logo, lx - lr, ly - lr, lr * 2, lr * 2); ctx.restore();

    // اسم الجهة أعلى اليمين
    ctx.direction = "rtl"; ctx.textAlign = "right"; ctx.fillStyle = BLUE;
    ctx.font = "700 74px 'Noto Kufi Arabic', Amiri, serif"; ctx.fillText(d.institute, W - 300, 330);
    ctx.font = "400 60px Amiri, serif"; ctx.fillStyle = "#333"; ctx.fillText(d.supervision, W - 300, 425);

    // البسملة والحمدلة
    ctx.textAlign = "center"; ctx.fillStyle = INK;
    ctx.font = "700 150px Amiri, serif"; ctx.fillText("بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ", W / 2, 640);
    ctx.font = "400 58px Amiri, serif"; ctx.fillText("الحمد لله الذي أكرمنا بتعلّم كتابه، والصلاة والسلام على المصطفى وآله وصحبه، وبعد:", W / 2, 760);

    // نص الشهادة
    const yEnd = paragraph(ctx, bodyRuns(d), 330, W - 330, 960, 150, "700 92px Amiri, serif", "700 104px Amiri, serif");

    // التوقيعات (بلا رسم توقيع)
    const sy = Math.max(yEnd + 90, 1880);
    const cols = [
      [W - 700, teacherTitle(d), d.teacherName],
      [W / 2, d.managerTitle, d.managerName],
      [700, d.directorTitle, d.directorName]
    ];
    ctx.textAlign = "center";
    cols.forEach(([x, t, n]) => {
      if (!t && !n) return;
      ctx.fillStyle = BLUE2; ctx.font = "700 72px 'Noto Kufi Arabic', Amiri, serif"; ctx.fillText(t, x, sy);
      ctx.fillStyle = INK; ctx.font = "700 70px Amiri, serif"; ctx.fillText(n || "", x, sy + 105);
    });
    ctx.save(); ctx.globalAlpha = 0.92; ctx.drawImage(stamp, 700 - 130, sy + 118, 260, 260); ctx.restore();

    // التاريخ ورقم الشهادة
    ctx.textAlign = "left"; ctx.fillStyle = INK; ctx.font = "700 66px Amiri, serif"; ctx.direction = "rtl";
    ctx.fillText((d.dateLabel ? d.dateLabel + ": " : "") + (d.date || ""), 300, H - 60);
    if (d.number) { ctx.textAlign = "right"; ctx.font = "400 54px Amiri, serif"; ctx.fillStyle = "#555"; ctx.fillText((d.numberLabel ? d.numberLabel + ": " : "") + d.number, W - 300, H - 60); }
    return canvas;
  }

  // ملف PDF بصفحة واحدة A4 أفقية فيها صورة الشهادة (JPEG)
  /* PDF من صفحة أو أكثر (صورة JPEG لكل صفحة، A4 أفقي) */
  function pdfFromJpegs(pages) {   // pages: [{bytes, w, h}]
    const pw = 842, ph = 595, n = pages.length;
    const enc = s => new TextEncoder().encode(s);
    const parts = []; const offs = []; let len = 0;
    const push = u => { parts.push(u); len += u.length; };
    push(enc("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"));
    const obj = (k, body) => { offs[k] = len; push(enc(k + " 0 obj\n")); body.forEach(push); push(enc("\nendobj\n")); };
    const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(1, [enc("<< /Type /Catalog /Pages 2 0 R >>")]);
    obj(2, [enc("<< /Type /Pages /Kids [" + pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ") + "] /Count " + n + " >>")]);
    pages.forEach((pg, i) => { const o = 3 + i * 3;
      obj(o, [enc(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${o + 1} 0 R >> >> /Contents ${o + 2} 0 R >>`)]);
      obj(o + 1, [enc(`<< /Type /XObject /Subtype /Image /Width ${pg.w} /Height ${pg.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.bytes.length} >>\nstream\n`), pg.bytes, enc("\nendstream")]);
      obj(o + 2, [enc(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)]); });
    const last = 2 + n * 3, xref = len;
    let x = "xref\n0 " + (last + 1) + "\n0000000000 65535 f \n"; for (let i = 1; i <= last; i++) x += String(offs[i]).padStart(10, "0") + " 00000 n \n";
    push(enc(x + `trailer\n<< /Size ${last + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    return new Blob(parts, { type: "application/pdf" });
  }
  function jpegOf(canvas) {
    const bin = atob(canvas.toDataURL("image/jpeg", 0.93).split(",")[1]);
    const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, w: canvas.width, h: canvas.height };
  }
  function pdfFromCanvas(canvas) { return pdfFromJpegs([jpegOf(canvas)]); }

  window.ExamCert = { draw, pdfFromCanvas, pdfFromJpegs, jpegOf, DEFAULTS, GRADES, gradeFor, teacherTitle };
})();
