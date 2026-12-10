// يبني الموقع من content/units/*.md إلى dist/.
// الاستخدام: node scripts/build.mjs [--content=DIR] [--public=DIR] [--out=DIR]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { marked } from 'marked';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const CONTENT = path.resolve(args.content ?? path.join(ROOT, 'content'));
const PUBLIC = path.resolve(args.public ?? path.join(ROOT, 'public'));
const OUT = path.resolve(args.out ?? path.join(ROOT, 'dist'));

const read = (p) => fs.readFileSync(p, 'utf8');
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };

// ---------- أدوات النص ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const AR = /[؀-ۿ]/;
// نمط iso() في docs/build_pdf_reference.py، مع رموز المعادلة (= + − ÷ ×) حتى تبقى
// معادلة إنجليزية داخل جملة عربية عزلاً واحداً لا كلمات يقلبها اتجاه السطر
const LATIN = "[A-Za-zΔ](?:[A-Za-zΔ0-9&'’ .,/\\-=+−÷×]*[A-Za-z0-9])?";
// رقم بأقواس متوازنة فقط، حتى لا يدخل قوس عربي في العزل اللاتيني
// والإشارة الملاصقة للرقم (+120,000 أو −120,000) داخل العزل حتى لا تنتقل إلى الجهة الأخرى
const NUM = '\\(\\d+(?:[.,]\\d+)*%?\\)|[+−]?\\d+(?:[.,]\\d+)*%?';

/** يعزل اللاتيني داخل الجمل العربية بـ bdi، ويلف الأرقام بخط Mono. لا يغير أي حرف. */
function processText(raw) {
  const t = unesc(raw);
  if (!/[A-Za-z0-9Δ]/.test(t)) return raw;
  if (!AR.test(t) && /[A-Za-zΔ]/.test(t)) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t);
    return `${m[1]}<bdi dir="ltr">${esc(m[2])}</bdi>${m[3]}`;
  }
  const re = new RegExp(`(${LATIN})|(${NUM})`, 'g');
  let out = '', last = 0, m;
  while ((m = re.exec(t))) {
    out += esc(t.slice(last, m.index));
    out += m[1] ? `<bdi dir="ltr">${esc(m[1])}</bdi>` : `<span class="num">${esc(m[2])}</span>`;
    last = re.lastIndex;
  }
  return out + esc(t.slice(last));
}
const processHtml = (html) => html.replace(/>([^<]+)</g, (_, t) => '>' + processText(t) + '<');

/** مثل md() في سكربت PDF: سطر فارغ قبل القوائم والجداول، دون تغيير أي نص. */
function md(s) {
  const startsBlock = /^(\s*[-*] |\s*\d+\. |\|)/;
  const o = [];
  for (const l of s.split('\n')) {
    if (startsBlock.test(l) && o.length && o.at(-1).trim() && !startsBlock.test(o.at(-1))) o.push('');
    o.push(l);
  }
  return marked.parse(o.join('\n'));
}
const inline = (s) => marked.parseInline(s);

/** الجداول: class الهوية، وغلاف تمرير، وخلايا رقمية، وصفوف المجاميع. */
function processTables(html) {
  return html
    .replace(/<table>/g, '<div class="table-wrap"><table class="lab-table">')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/<tr>([\s\S]*?)<\/tr>/g, (m, row) => {
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
      const filled = cells.filter((c) => c.trim());
      const total = filled.length > 0 && filled.every((c) => c.includes('<strong>'));
      const newRow = row.replace(/<td([^>]*)>([\s\S]*?)<\/td>/g, (cm, attrs, c) => {
        const plain = c.replace(/<[^>]+>/g, '').trim();
        if (!/^\(?\d[\d,.]*%?\)?$/.test(plain)) return cm;
        const cls = plain.startsWith('(') ? 'num loss' : 'num';
        return `<td${attrs} class="${cls}">${c}</td>`;
      });
      return `<tr${total ? ' class="total"' : ''}>${newRow}</tr>`;
    });
}

// إحالة PDF مثل «(الإجابات في آخر الوثيقة.)»: الموقع يعرض الإجابات والتحليل في مكانها، فتُحذف من الموقع فقط.
// تبقى في ملف md لأن PDF يحتاجها. عامة لكل الوحدات: أي فقرة كاملة بين قوسين تحيل إلى «آخر الوثيقة».
const DOC_REF = /^\([^()]*آخر الوثيقة[^()]*\)$/;
const dropDocRefs = (html) => html.replace(/<p>([^<]*)<\/p>\s*/g, (m, t) => (DOC_REF.test(t.trim()) ? '' : m));

// ---------- الكتل ----------
const TAGS = {
  'مفهوم': ['lab-block lab-concept', 'مفهوم'],
  'معادلة': ['lab-formula', 'معادلة'],
  'مثال': ['lab-block lab-example', 'مثال محلول'],
  'خطأ': ['lab-block lab-mistake', 'خطأ شائع'],
  'تمرين': ['lab-block lab-exercise', 'تمرين'],
  'قرار': ['lab-block lab-decision', 'حالة قرار'],
  'اشرحها': ['lab-block lab-explain', 'اشرحها بكلماتك'],
};

// مستويات متعددة (مفتاح results اختياري): جدول نتائج بهوامشها، والأخيرة هي النتيجة الرئيسية
function renderCalcResults(calc) {
  const marginBase = (r) => calc.fields.find((f) => f.id === r.marginOf)?.label ?? '';
  const hasMargin = calc.results.some((r) => r.marginOf);
  const rows = calc.results.map((r, i) => `
    <tr class="calc-level${i === calc.results.length - 1 ? ' is-key' : ''}" data-result="${esc(r.id)}">
      <th scope="row">${esc(r.label)}${r.en ? ` <span class="calc-en">${esc(r.en)}</span>` : ''}</th>
      <td class="num"><output class="calc-out num" data-out="${esc(r.id)}"></output></td>
      ${hasMargin ? `<td class="num"><span class="calc-margin num" data-margin="${esc(r.id)}"></span></td>` : ''}
    </tr>`).join('');
  return `<div class="calc-results" aria-live="polite">
    <div class="table-wrap"><table class="lab-table calc-table">
      <thead><tr><th scope="col">المستوى</th><th scope="col" class="num">${calc.results.some((r) => r.num) ? 'القيمة' : 'المبلغ'}</th>${hasMargin ? `<th scope="col" class="num" title="من ${esc(marginBase(calc.results[0]))}">الهامش</th>` : ''}</tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="calc-result-why"></p>
  </div>`;
}

function renderCalc(calc) {
  const rows = calc.fields.map((f) => `
      <div class="calc-row" data-field="${esc(f.id)}">
        <label for="calc-${esc(f.id)}">${f.sign === 0 ? '' : `<span class="calc-op" aria-hidden="true">${f.sign > 0 ? '+' : '−'}</span> `}${esc(f.label)} <span class="calc-en">${esc(f.en)}</span></label>
        <input id="calc-${esc(f.id)}" class="calc-input" type="text" inputmode="decimal" dir="ltr" autocomplete="off" value="${esc(Number(f.value).toLocaleString('en-US'))}">
        <p class="calc-why" data-why="${esc(f.id)}"></p>
      </div>`).join('');
  return `
<section class="lab-block calc" data-calc="${esc(JSON.stringify(calc))}" aria-labelledby="calc-title">
  <span class="lab-tag">حاسبة تفاعلية</span>
  <h3 id="calc-title">${esc(calc.title)}</h3>
  <p>${esc(calc.intro ?? '')}</p>
  <div class="calc-rows">${rows}</div>
  ${calc.results ? renderCalcResults(calc) : `<div class="calc-result" aria-live="polite">
    <span class="calc-result-label">${esc(calc.resultLabel)} <span class="calc-en">${esc(calc.resultEn)}</span> =</span>
    <output class="calc-out num" for="${calc.fields.map((f) => 'calc-' + f.id).join(' ')}"></output>
    <p class="calc-result-why"></p>
  </div>`}
  <button type="button" class="btn-secondary calc-reset">أعد أرقام المثال</button>
</section>`;
}

function renderBlock(kind, title, body, ctx) {
  const tag = TAGS[kind];
  if (!tag) throw new Error(`نوع كتلة غير معروف «${kind}» في ${ctx.file}`);
  const [cls, label] = tag;
  const head = `<span class="lab-tag">${label}</span><h3>${inline(title)}</h3>`;

  if (kind === 'معادلة') {
    const lines = body.split('\n').filter((l) => l.trim());
    const [ar = '', en = '', ...notes] = lines;
    const note = notes.length ? `<div class="note">${notes.map((n) => `<p>${inline(n)}</p>`).join('')}</div>` : '';
    let html = `<div class="${cls}">${head}<div class="eq">${inline(ar)}</div><div class="en" dir="ltr">${esc(en)}</div>${note}</div>`;
    if (ctx.calc && !ctx.calcPlaced && en.includes(ctx.calc.afterFormula)) {
      html += renderCalc(ctx.calc);
      ctx.calcPlaced = true;
    }
    return html;
  }

  if (kind === 'تمرين') {
    let h = dropDocRefs(md(body));
    const start = h.lastIndexOf('<ol');
    if (start !== -1) {
      const end = h.indexOf('</ol>', start);
      let q = 0;
      const list = h.slice(start, end).replace(/<li>([\s\S]*?)<\/li>/g, (_, c) => {
        const i = q++;
        const ans = ctx.exAnswers[i] ?? '<p>لا توجد إجابة مكتوبة لهذا السؤال في الوثيقة.</p>';
        return `<li class="ex-q" data-q="${i}">
<div class="ex-text">${c}</div>
<label class="sr-only" for="ex-${i}">إجابتك عن السؤال ${i + 1}</label>
<textarea id="ex-${i}" class="ex-answer" rows="2" placeholder="اكتب إجابتك هنا أولاً"></textarea>
<button type="button" class="btn ex-reveal" disabled>اكشف الإجابة</button>
<div class="ex-solution" hidden>
<span class="lab-tag">الإجابة</span>
<div class="ex-solution-text">${ans}</div>
<div class="ex-grade" role="group" aria-label="صحّح إجابتك بنفسك">
<button type="button" class="btn-grade" data-grade="correct" aria-pressed="false">إجابتي صحيحة</button>
<button type="button" class="btn-grade" data-grade="wrong" aria-pressed="false">إجابتي خاطئة</button>
</div>
</div>
</li>`;
      });
      h = h.slice(0, start) + list.replace(/^<ol/, '<ol class="ex-list"') + h.slice(end);
      ctx.exCount += q;
    }
    return `<div class="${cls}" id="exercise">${head}${h}</div>`;
  }

  if (kind === 'قرار') {
    let h = dropDocRefs(md(body));
    h = h.replace(/<ul>\s*((?:<li><strong>[^<]{1,3}<\/strong>[\s\S]*?<\/li>\s*)+)<\/ul>/, (_, items) => {
      const opts = [...items.matchAll(/<li><strong>([^<]{1,3})<\/strong>([\s\S]*?)<\/li>/g)].map(([, letter, text]) => {
        const v = letter.replace(/[.\s]/g, '');
        return `<label class="lab-option"><input type="radio" name="decision" value="${esc(v)}"> <span class="opt-text"><b>${letter}</b>${text}</span></label>`;
      });
      return `<div class="lab-options" role="radiogroup" aria-label="الخيارات">${opts.join('')}</div>`;
    });
    const analysis = ctx.decisionHtml ?? '<p>لا يوجد تحليل مكتوب في الوثيقة.</p>';
    return `<div class="${cls}" id="decision">${head}${h}
<div class="dec-why">
<label for="dec-why">تبريرك (إلزامي)</label>
<textarea id="dec-why" rows="3" placeholder="ما أثر اختيارك على قائمة الدخل، والميزانية، والنقد؟"></textarea>
<p class="hint">اختر خياراً واكتب تبريرك (15 حرفاً على الأقل) ليظهر التحليل.</p>
<button type="button" class="btn dec-reveal" disabled>اعرض التحليل</button>
</div>
<div class="dec-analysis" hidden><span class="lab-tag">تحليل حالة القرار</span>${analysis}</div>
</div>`;
  }

  if (kind === 'اشرحها') {
    return `<div class="${cls}" id="explain">${head}<div class="explain-q">${md(body)}</div>
<label class="sr-only" for="explain-text">إجابتك بكلماتك</label>
<textarea id="explain-text" rows="7" placeholder="اكتب إجابتك في 5 إلى 7 أسطر. تُحفظ تلقائياً."></textarea>
<div class="explain-actions"><button type="button" class="btn explain-copy">انسخ</button><span class="explain-status" aria-live="polite"></span></div>
</div>`;
  }

  return `<div class="${cls}">${head}${md(body)}</div>`;
}

// ---------- قسم الإجابات والتحليل ----------
function parseAnswers(text) {
  const res = { exAnswers: [], decisionHtml: null, extra: '' };
  if (!text) return res;
  const parts = text.split(/^### (.+)$/m); // [قبل, عنوان1, نص1, عنوان2, نص2...]
  let extra = parts[0].trim() ? md(parts[0]) : '';
  for (let i = 1; i < parts.length; i += 2) {
    const heading = parts[i].trim(), body = parts[i + 1] ?? '';
    if (heading.includes('التمرين')) {
      const html = md(body);
      const ol = /<ol[^>]*>([\s\S]*?)<\/ol>/.exec(html);
      res.exAnswers = ol ? [...ol[1].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]) : [];
    } else if (heading.includes('القرار')) {
      res.decisionHtml = md(body);
    } else {
      extra += `<h3>${inline(heading)}</h3>${md(body)}`;
    }
  }
  res.extra = extra;
  return res;
}

// ---------- تحليل ملف وحدة ----------
function buildUnit(file, id, calc) {
  const text = read(file).replace(/\r\n/g, '\n');
  let lines = text.split('\n');
  const h1i = lines.findIndex((l) => /^# /.test(l));
  const fullTitle = h1i >= 0 ? lines[h1i].slice(2).trim() : `الوحدة ${Number(id)}`;
  if (h1i >= 0) lines.splice(h1i, 1);

  const ai = lines.findIndex((l) => /^## الإجابات/.test(l));
  const answersText = ai >= 0 ? lines.slice(ai + 1).join('\n') : '';
  if (ai >= 0) lines = lines.slice(0, ai);

  const ctx = { file, calc, calcPlaced: false, exCount: 0, ...parseAnswers(answersText) };
  const out = [];
  let buf = [];
  const flush = () => { if (buf.join('').trim()) out.push(md(buf.join('\n'))); buf = []; };
  for (let i = 0; i < lines.length; i++) {
    const m = /^::: (\S+) \| (.+)$/.exec(lines[i].trim());
    if (m) {
      flush();
      const body = [];
      i++;
      while (i < lines.length && lines[i].trim() !== ':::') body.push(lines[i++]);
      if (i >= lines.length) throw new Error(`كتلة «${m[2]}» بلا إغلاق ::: في ${file}`);
      out.push(renderBlock(m[1], m[2].trim(), body.join('\n'), ctx));
    } else if (lines[i].trim() === '---') {
      // فاصل زخرفي، يُحذف كما في PDF
    } else {
      buf.push(lines[i]);
    }
  }
  flush();
  if (ctx.extra) out.push(`<details class="answers-extra"><summary>الإجابات والتحليل</summary>${ctx.extra}</details>`);
  if (calc && !ctx.calcPlaced) out.push(renderCalc(calc));

  const hoursM = /الزمن المتوقع\s*\|\s*([^|(]+)/.exec(text);
  const hoursText = hoursM ? hoursM[1].trim() : '';
  const hours = hoursM ? parseFloat(hoursM[1]) || 0 : 0;
  const trackM = /\|\s*المسار\s*\|\s*([^|]+)\|/.exec(text);
  const track = trackM ? trackM[1].split(':').pop().trim() : '';
  return { fullTitle, html: processTables(out.join('\n')), exCount: ctx.exCount, hours, hoursText, track };
}

// ---------- القوالب ----------
const ICON = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>';

function page({ title, base, bodyAttrs, main, data = '' }) {
  const body = processHtml(`
<a class="skip" href="#main">انتقل إلى المحتوى</a>
<header class="site-header"><div class="wrap"><a class="brand" href="${base}">مختبر رأس المال والقرار</a></div></header>
<div id="save-error" class="save-error" role="alert" hidden></div>
<main id="main" class="wrap">${main}</main>
<footer class="site-footer"><div class="wrap">
  <div class="data-tools">
    <span class="data-tools-label">تقدّمك محفوظ في هذا المتصفح فقط:</span>
    <button type="button" class="btn-secondary" data-action="export">تصدير JSON</button>
    <label class="btn-secondary file-btn">استيراد JSON<input type="file" accept="application/json,.json" data-action="import" class="sr-only"></label>
  </div>
  <p class="lab-ref">مختبر رأس المال والقرار · للتعلم الشخصي</p>
</div></footer>`);
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${base}assets/tokens.css?v=${VER['tokens.css']}">
<link rel="stylesheet" href="${base}assets/lesson-blocks.css?v=${VER['lesson-blocks.css']}">
<link rel="stylesheet" href="${base}assets/site.css?v=${VER['site.css']}">
<script type="module" src="${base}assets/app.js?v=${VER['app.js']}"></script>
</head>
<body class="lab" ${bodyAttrs}>${body}${data}
</body>
</html>
`;
}

function downloads(u, pos) {
  const lesson = u.hasPdf
    ? `<a class="lab-download" href="unit-${u.id}.pdf" download="الوحدة-${u.id}-${esc(u.slug)}.pdf">${ICON}تنزيل الدرس PDF</a>`
    : '<span class="soon">الدرس PDF قريباً</span>';
  const deck = u.hasDeck
    ? `<a class="deck-link" href="deck-${u.id}.pdf" download>${ICON}تنزيل العرض PDF</a>`
    : '<span class="soon">العرض قريباً</span>';
  return `<div class="downloads downloads-${pos}">${lesson}${deck}</div>`;
}

const TASKS = [
  ['learn', 'تعلّم', 'اقرأ الدرس والمثال المحلول.'],
  ['practice', 'تمرين', 'حلّ أسئلة التمرين وصحّح إجاباتك.'],
  ['apply', 'تطبيق', 'حلّ حالة القرار وجرّب الحاسبة.'],
  ['review', 'مراجعة', 'اكتب «اشرحها بكلماتك» وأرسلها للمراجعة.'],
];

function unitPage(u) {
  const tasks = TASKS.map(([k, name, desc]) =>
    `<li><label class="task"><input type="checkbox" data-task="${k}"> <span><b>${name}</b> ${desc}</span></label></li>`).join('');
  const rating = [1, 2, 3, 4, 5].map((n) =>
    `<label class="rate"><input type="radio" name="rating" value="${n}"><span>${n}</span></label>`).join('');
  const main = `
<nav class="crumbs" aria-label="مسار التنقل"><a href="../../">الرئيسية</a> <span aria-hidden="true">/</span> الوحدة ${Number(u.id)}</nav>
<div class="unit-status" aria-live="polite">
  <span class="badge badge-completed" data-badge="completed" hidden>مكتملة</span>
  <span class="badge badge-mastered" data-badge="mastered" hidden>متقنة</span>
</div>
<h1 class="t-display">${inline(u.fullTitle)}</h1>
${downloads(u, 'top')}
<article class="lesson">
${u.html}
</article>
<section class="unit-tasks" id="tasks" aria-labelledby="tasks-title">
  <h2 id="tasks-title">مهام الوحدة</h2>
  <p>الإكمال والإتقان مؤشران منفصلان. <b>مكتملة</b>: أنهيت المهام الأربع. <b>متقنة</b>: تقييمك الذاتي 4 أو 5، واخترت «إجابتي صحيحة» لكل أسئلة التمرين.</p>
  <ul class="task-list">${tasks}</ul>
  <fieldset class="rating">
    <legend>تقييمك الذاتي لفهم الوحدة</legend>
    <div class="rate-row">${rating}</div>
    <p class="hint">1 = لم أفهمها بعد · 5 = أستطيع شرحها لغيري</p>
  </fieldset>
  <ul class="mastery-check" aria-live="polite">
    <li data-check="rating">التقييم الذاتي 4 أو 5</li>
    <li data-check="exercise">«إجابتي صحيحة» لكل أسئلة التمرين (${u.exCount})</li>
  </ul>
</section>
${downloads(u, 'bottom')}`;
  return page({
    title: `${u.fullTitle} · مختبر رأس المال والقرار`,
    base: '../../',
    bodyAttrs: `data-page="unit" data-unit="${u.id}" data-ex-count="${u.exCount}"`,
    main,
  });
}

function homePage(units, cp, oc) {
  const open = units.filter((u) => u.open);
  const cards = units.map((u) => {
    const no = `<span class="unit-no">الوحدة ${Number(u.id)}</span>`;
    const title = `<span class="unit-title">${esc(u.title)}</span>`;
    if (!u.open) return `<li><div class="unit-card is-soon" aria-disabled="true">${no}${title}<span class="soon-tag">قريباً</span></div></li>`;
    const meta = [u.hoursText && `الزمن: ${esc(u.hoursText)}`, u.exCount && `${u.exCount} أسئلة تمرين`].filter(Boolean).join(' · ');
    return `<li><a class="unit-card" href="units/${u.id}/">${no}${title}<span class="unit-meta">${meta}</span>
<span class="badges"><span class="badge badge-completed" data-card="${u.id}" data-badge="completed" hidden>مكتملة</span><span class="badge badge-mastered" data-card="${u.id}" data-badge="mastered" hidden>متقنة</span></span></a></li>`;
  }).join('\n');
  const totalHours = open.reduce((s, u) => s + u.hours, 0);
  const main = `
<section class="hero">
  <p class="eyebrow">منهج مالية الشركات في ${units.length} وحدة</p>
  <h1 class="t-display">مختبر رأس المال والقرار</h1>
  <p class="lead">افهم المفهوم، وتذكّره، وطبّقه على قرار حقيقي. لكل وحدة درس تفاعلي، وملف PDF للقراءة والتنزيل.</p>
</section>
<section class="dashboard" aria-labelledby="dash-title">
  <h2 id="dash-title">تقدّمك</h2>
  <div class="stats">
    <div class="stat"><span class="stat-value"><span data-stat="completed">0</span> <span class="stat-of">من ${units.length}</span></span><span class="stat-label">وحدات مكتملة</span></div>
    <div class="stat"><span class="stat-value"><span data-stat="mastered">0</span> <span class="stat-of">من ${units.length}</span></span><span class="stat-label">وحدات متقنة</span></div>
    <div class="stat"><span class="stat-value"><span data-stat="hours">0</span> <span class="stat-of">من ${totalHours}</span></span><span class="stat-label">ساعات تقديرية أنجزتها من الوحدات المتاحة</span></div>
  </div>${progressBar(open)}
</section>
<section aria-labelledby="units-title">
  <h2 id="units-title">الوحدات</h2>
  <ol class="units">${cards}</ol>
</section>${cp ? `
<section aria-labelledby="cp-title">
  <h2 id="cp-title">مشروع التخرج</h2>
  <a class="capstone-card" href="capstone/"><span class="unit-title">${esc(cp.title)}</span><span class="unit-meta">${esc(cp.lead)}</span></a>
</section>` : ''}${oc ? outcomesSection(open, cp, oc) : ''}`;
  const data = `<script type="application/json" id="units-data">${JSON.stringify(open.map((u) => ({ id: u.id, hours: u.hours, exCount: u.exCount })))}</script>`;
  return page({ title: 'مختبر رأس المال والقرار', base: '', bodyAttrs: 'data-page="home"', main, data });
}

// ---------- شريط التقدم (الرئيسية) ----------
function progressBar(open) {
  const groups = [];
  for (const u of open) {
    const last = groups[groups.length - 1];
    if (last && last.track === u.track) last.units.push(u); else groups.push({ track: u.track, units: [u] });
  }
  const grp = groups.map((g) => `<div class="pb-grp" style="flex: ${g.units.length}"><div class="pb-cells">`
    + g.units.map((u) => {
      const label = `الوحدة ${Number(u.id)}: ${esc(u.title)}`;
      return `<a class="pb-c" href="units/${u.id}/" data-pb="${u.id}" data-label="${label}" title="${label}" aria-label="${label} · لم تُنجز"></a>`;
    }).join('') + `</div><span class="pb-gl">${esc(g.track)}</span></div>`).join('');
  return `
  <div class="progress-bar">
    <p class="pb-line">الإتقان: <span data-stat="pb-mastered">0</span> من ${open.length} وحدة (<span data-stat="pb-pct">0</span>%)</p>
    <div class="pb-row">${grp}</div>
    <div class="pb-key"><span><span class="pb-sw is-mastered"></span>متقنة</span><span><span class="pb-sw is-completed"></span>مكتملة</span><span><span class="pb-sw"></span>لم تُنجز</span></div>
  </div>`;
}

// ---------- ماذا تخرج به (الرئيسية) ----------
function outcomesSection(open, cp, oc) {
  const stats = [
    [open.length, 'وحدة'],
    [open.reduce((s, u) => s + u.hours, 0), 'ساعة تقديرية'],
    [open.reduce((s, u) => s + (u.exCount || 0), 0), 'سؤال تمرين'],
    [open.length, 'حالة قرار'],
    ...(cp ? [[cp.stages.length, 'مراحل مشروع التخرج']] : []),
  ].map(([v, l]) => `<div class="oc-stat"><span class="oc-num" data-oc-num>${v}</span><span class="oc-label">${l}</span></div>`).join('');
  const cards = oc.cards.map((c) => `<li class="oc-card"><span class="oc-units">${esc(c.units)}</span>`
    + `<span class="oc-title">${esc(c.title)}</span><span class="oc-text">${esc(c.text)}</span></li>`).join('\n');
  return `
<section class="outcomes" aria-labelledby="oc-title">
  <h2 id="oc-title">${esc(oc.title)}</h2>
  <div class="oc-stats">${stats}</div>
  <ul class="oc-cards">${cards}</ul>
  <p class="oc-method">${esc(oc.method)}</p>
</section>`;
}

// ---------- مشروع التخرج ----------
const CP_FILES = [
  ['capstone-model.xlsx', 'نموذج-موزع-المدينة.xlsx', 'تنزيل النموذج Excel'],
  ['capstone-guide.pdf', 'مشروع-التخرج-الدليل-الكامل.pdf', 'تنزيل الدليل الكامل PDF'],
];

function capstonePage(cp) {
  const dl = (pos) => `<div class="downloads downloads-${pos}">${CP_FILES.map(([f, name, label]) =>
    `<a class="lab-download" href="${f}" download="${esc(name)}">${ICON}${label}</a>`).join('')}</div>`;
  const stages = cp.stages.map((s, i) => `<li class="capstone-stage"><span class="unit-no">المرحلة ${i + 1}</span>`
    + `<span class="unit-title">${esc(s.title)}</span><span class="unit-meta">${esc(s.desc)}</span></li>`).join('\n');
  const main = `
<nav class="crumbs" aria-label="مسار التنقل"><a href="../">الرئيسية</a> <span aria-hidden="true">/</span> مشروع التخرج</nav>
<h1 class="t-display">${esc(cp.title)}</h1>
<p class="lead capstone-lead">${esc(cp.lead)}</p>
${dl('top')}
<section aria-labelledby="cp-stages">
  <h2 id="cp-stages">المراحل التسع</h2>
  <ol class="capstone-stages">${stages}</ol>
</section>
<section aria-labelledby="cp-howto">
  <h2 id="cp-howto">كيف تستعمل الملف؟</h2>
  <p>${esc(cp.howto)}</p>
</section>
${dl('bottom')}`;
  return page({ title: `${cp.title} · مختبر رأس المال والقرار`, base: '../', bodyAttrs: 'data-page="capstone"', main });
}

// ---------- tokens.css ----------
function tokensCss() {
  const t = JSON.parse(read(path.join(ROOT, 'design/tokens.json')));
  const v = [];
  for (const c of t.color.tokens) v.push(`  --${c.name}: ${c.value};`);
  for (const [k, f] of Object.entries(t.type.families)) v.push(`  --font-${k}: ${f};`);
  for (const s of t.spacing.tokens) v.push(`  --${s.name}: ${s.value};`);
  for (const r of t.radius.tokens) v.push(`  --${r.name}: ${r.value};`);
  let css = `/* مولّد من design/tokens.json — لا تعدّله يدوياً */\n:root {\n${v.join('\n')}\n}\n`;
  for (const g of t.type.groups) for (const s of g.styles) {
    css += `.${s.name} { font-family: var(--font-${s.family ?? g.family}); font-size: ${s.fontSize}; line-height: ${s.lineHeight}; font-weight: ${s.fontWeight}; }\n`;
  }
  return css;
}

// ---------- البناء ----------
// ---------- رمز الإصدار في روابط الملفات ----------
// يتغير مع محتوى الملف، فيجلب المتصفح والخادم النسخة الجديدة بعد كل نشر
const VER = {};
const hash8 = (s) => createHash('sha256').update(s).digest('hex').slice(0, 8);
function computeVersions() {
  VER['tokens.css'] = hash8(tokensCss());
  VER['lesson-blocks.css'] = hash8(read(path.join(ROOT, 'design/lesson-blocks.css')));
  VER['site.css'] = hash8(read(path.join(ROOT, 'src/site.css')));
  VER['calc.js'] = hash8(read(path.join(ROOT, 'src/calc.js')));
  VER['app.js'] = hash8(read(path.join(ROOT, 'src/app.js')) + VER['calc.js']);
}

function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  computeVersions();
  const meta = JSON.parse(read(path.join(CONTENT, 'units.json')));
  const unitsDir = path.join(CONTENT, 'units');
  const files = fs.readdirSync(unitsDir).filter((f) => /^\d{2}\.md$/.test(f)).sort();
  const known = new Map(meta.map((m) => [m.id, m]));
  for (const f of files) if (!known.has(f.slice(0, 2))) known.set(f.slice(0, 2), { id: f.slice(0, 2), title: '', slug: `وحدة-${f.slice(0, 2)}` });

  const units = [...known.values()].sort((a, b) => a.id.localeCompare(b.id)).map((m) => {
    const mdFile = path.join(unitsDir, `${m.id}.md`);
    if (!fs.existsSync(mdFile)) return { ...m, open: false };
    const calcFile = path.join(unitsDir, `${m.id}.calc.json`);
    const calc = fs.existsSync(calcFile) ? JSON.parse(read(calcFile)) : null;
    const pub = path.join(PUBLIC, 'units', m.id);
    const u = {
      ...m, open: true, ...buildUnit(mdFile, m.id, calc),
      hasPdf: fs.existsSync(path.join(pub, `unit-${m.id}.pdf`)),
      hasDeck: fs.existsSync(path.join(pub, `deck-${m.id}.pdf`)),
    };
    if (!u.title) u.title = u.fullTitle.replace(/^الوحدة\s*\d+\s*:\s*/, '');
    write(path.join(OUT, 'units', m.id, 'index.html'), unitPage(u));
    if (fs.existsSync(pub)) fs.cpSync(pub, path.join(OUT, 'units', m.id), { recursive: true });
    console.log(`وحدة ${m.id}: ${u.exCount} أسئلة، PDF ${u.hasPdf ? 'موجود' : 'قريباً'}، العرض ${u.hasDeck ? 'موجود' : 'قريباً'}`);
    return u;
  });

  const cpFile = path.join(CONTENT, 'capstone.json');
  const cp = fs.existsSync(cpFile) ? JSON.parse(read(cpFile)) : null;
  if (cp) {
    write(path.join(OUT, 'capstone', 'index.html'), capstonePage(cp));
    const cpPub = path.join(PUBLIC, 'capstone');
    if (fs.existsSync(cpPub)) fs.cpSync(cpPub, path.join(OUT, 'capstone'), { recursive: true });
    console.log('مشروع التخرج: الصفحة مبنية');
  }
  const ocFile = path.join(CONTENT, 'outcomes.json');
  const oc = fs.existsSync(ocFile) ? JSON.parse(read(ocFile)) : null;
  write(path.join(OUT, 'index.html'), homePage(units, cp, oc));
  write(path.join(OUT, 'assets/tokens.css'), tokensCss());
  fs.copyFileSync(path.join(ROOT, 'design/lesson-blocks.css'), path.join(OUT, 'assets/lesson-blocks.css'));
  for (const f of ['site.css', 'calc.js']) fs.copyFileSync(path.join(ROOT, 'src', f), path.join(OUT, 'assets', f));
  write(path.join(OUT, 'assets/app.js'), read(path.join(ROOT, 'src/app.js')).replace("from './calc.js';", `from './calc.js?v=${VER['calc.js']}';`));
  write(path.join(OUT, '.nojekyll'), '');
  console.log(`تم البناء: ${units.filter((u) => u.open).length} وحدة مفتوحة من ${units.length} ← ${OUT}`);
}

main();
