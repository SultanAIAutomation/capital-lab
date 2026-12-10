// فحوص آلية بعد البناء. الاستخدام: npm run build && npm run verify
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const read = (p) => fs.readFileSync(p, 'utf8');
let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : '\n    ' + detail}`);
  if (!ok) failed++;
};
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const bodyOf = (html) => html.slice(html.indexOf('<body')).replace(/<script[\s\S]*?<\/script>/g, '');
const textOf = (html) => unesc(bodyOf(html)
  .replace(/<\/?(?:span|bdi|strong|em|b|a|code)(?=[\s>])[^>]*>/g, '')
  .replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');

const metaUnits = JSON.parse(read(path.join(ROOT, 'content/units.json')));
const mdFiles = fs.readdirSync(path.join(ROOT, 'content/units')).filter((f) => /^\d{2}\.md$/.test(f));

for (const f of mdFiles) {
  const id = f.slice(0, 2);
  const md = read(path.join(ROOT, 'content/units', f)).replace(/\r\n/g, '\n');
  const pageFile = path.join(DIST, 'units', id, 'index.html');
  check(`الوحدة ${id}: الصفحة موجودة`, fs.existsSync(pageFile));
  if (!fs.existsSync(pageFile)) continue;
  const html = read(pageFile);
  const text = textOf(html);

  // 1) كل رقم في الملف موجود في الصفحة بنفس العدد على الأقل
  const count = (s, re) => (s.match(re) || []).length;
  const nums = [...new Set(md.match(/\d+(?:[.,]\d+)*/g))];
  const missing = nums.filter((n) => {
    const re = new RegExp(`(?<![\\d.,])${n.replace(/[.,]/g, '\\$&')}(?![\\d]|[.,]\\d)`, 'g');
    return count(text, re) < count(md.replace(/^\s*\d+\. /gm, ''), re);
  });
  check(`الوحدة ${id}: كل الأرقام (${nums.length} رقماً مختلفاً) موجودة بعددها`, missing.length === 0, 'ناقصة: ' + missing.join('، '));

  // 2) كل نص في الملف موجود كما هو (بعد إزالة علامات Markdown)
  const skip = new Set(['## الإجابات والتحليل', '### إجابات التمرين', '### تحليل حالة القرار']);
  // إحالات PDF مثل «(الإجابات في آخر الوثيقة.)»: تبقى في md وتُحذف من الموقع
  const DOC_REF = /^\([^()]*آخر الوثيقة[^()]*\)$/;
  const docRefs = md.split('\n').map((l) => l.trim()).filter((l) => DOC_REF.test(l));
  const fragments = [];
  for (const line of md.split('\n')) {
    const l = line.trim();
    if (!l || l === ':::' || l === '---' || skip.has(l) || DOC_REF.test(l) || /^\|[-| ]+\|$/.test(l)) continue;
    const blk = /^::: (\S+) \| (.+)$/.exec(l);
    if (blk) { fragments.push(blk[2]); continue; }
    const clean = l.replace(/\*\*/g, '').replace(/^#+ /, '').replace(/^[-*] /, '').replace(/^\d+\. /, '');
    if (clean.startsWith('|')) clean.split('|').map((c) => c.trim()).filter(Boolean).forEach((c) => fragments.push(c));
    else fragments.push(clean);
  }
  const lost = fragments.filter((fr) => !text.includes(fr.replace(/\s+/g, ' ')));
  check(`الوحدة ${id}: كل النصوص (${fragments.length} مقطعاً) معروضة كما هي`, lost.length === 0, lost.slice(0, 5).join('\n    '));
  const shown = docRefs.filter((r) => text.includes(r));
  check(`الوحدة ${id}: إحالات «آخر الوثيقة» (${docRefs.length}) باقية في md ومخفية من الموقع`, shown.length === 0, shown.join('، '));

  // 3) لا لاتيني غير معزول داخل جملة عربية، ولا رقم خارج خط Mono
  const body = bodyOf(html).replace(/<bdi[^>]*>[\s\S]*?<\/bdi>/g, '◊').replace(/<span class="num[^"]*">[^<]*<\/span>/g, '◊');
  const nodes = [...body.matchAll(/>([^<]+)</g)].map((m) => unesc(m[1])).filter((t) => t.trim());
  const badLatin = nodes.filter((t) => /[؀-ۿ]/.test(t) && /[A-Za-z]/.test(t));
  check(`الوحدة ${id}: كل مصطلح إنجليزي داخل جملة عربية ملفوف بـ bdi`, badLatin.length === 0, badLatin.slice(0, 5).join('\n    '));
  const badNum = nodes.filter((t) => /\d/.test(t));
  check(`الوحدة ${id}: كل رقم معروض بخط Mono (span.num أو bdi)`, badNum.length === 0, badNum.slice(0, 5).join('\n    '));

  // 4) التنزيلات
  const meta = metaUnits.find((m) => m.id === id);
  const pdf = path.join(DIST, 'units', id, `unit-${id}.pdf`);
  if (fs.existsSync(path.join(ROOT, 'public/units', id, `unit-${id}.pdf`))) {
    const dl = `href="unit-${id}.pdf" download="الوحدة-${id}-${meta.slug}.pdf"`;
    check(`الوحدة ${id}: زر «تنزيل الدرس PDF» أعلى الصفحة وأسفلها باسم الوحدة-${id}-${meta.slug}.pdf`, count(html, new RegExp(dl, 'g')) === 2 && fs.existsSync(pdf));
  }
  const hasDeck = fs.existsSync(path.join(ROOT, 'public/units', id, `deck-${id}.pdf`));
  check(`الوحدة ${id}: العرض ${hasDeck ? 'رابط تنزيل' : '«العرض قريباً» بلا رابط مكسور'}`,
    hasDeck ? html.includes(`href="deck-${id}.pdf"`) : html.includes('العرض قريباً') && !html.includes(`deck-${id}.pdf`));

  // كتل الدرس الملونة: عددها في الصفحة = عددها في الملف
  const KINDS = [['مفهوم', /class="lab-block lab-concept"/g], ['معادلة', /class="lab-formula"/g], ['مثال', /class="lab-block lab-example"/g], ['خطأ', /class="lab-block lab-mistake"/g]];
  const blockCounts = KINDS.map(([k, re]) => [k, count(md, new RegExp(`^::: ${k} \\|`, 'gm')), count(html, re)]);
  check(`الوحدة ${id}: الكتل الملونة (${blockCounts.map(([k, a]) => `${k} ${a}`).join('، ')})`, blockCounts.every(([, a, b]) => a === b), JSON.stringify(blockCounts));

  // 5) التفاعل
  const qCount = count(html, /class="ex-q"/g);
  const exAns = count(md.split(/^### إجابات التمرين/m)[1]?.split(/^### /m)[0] ?? '', /^\d+\. /gm);
  check(`الوحدة ${id}: ${qCount} أسئلة تمرين، لكل منها إجابة مخفية (${exAns})`, qCount > 0 && qCount === exAns && count(html, /class="ex-solution" hidden/g) === qCount);
  check(`الوحدة ${id}: حالة القرار بخيارات ${count(html, /name="decision"/g)} وتبرير إلزامي (15 حرفاً) وتحليل مخفي`,
    count(html, /name="decision"/g) >= 2 && html.includes('id="dec-why"') && html.includes('class="dec-analysis" hidden') && textOf(html).includes('15 حرفاً على الأقل'));
  const hasCalc = fs.existsSync(path.join(ROOT, 'content/units', `${id}.calc.json`));
  check(`الوحدة ${id}: الحاسبة ${hasCalc ? 'معروضة' : 'غير مطلوبة'}`, !hasCalc || count(html, /class="lab-block calc"/g) === 1);
  check(`الوحدة ${id}: «اشرحها» بحقل وزر نسخ`, html.includes('id="explain-text"') && html.includes('explain-copy'));
  check(`الوحدة ${id}: 4 مهام وتقييم 1–5`, count(html, /data-task=/g) === 4 && count(html, /name="rating"/g) === 5);
}

// 6) الحاسبات: كل ملف NN.calc.json بقيمه الافتراضية يعطي نتائج المثال المحلول
const { compute, computeResults, fmt, fmtPct, parseNum } = await import(pathToFileURL(path.join(DIST, 'assets/calc.js')).href);
const EXPECT = {
  '01': { total: '(160,000)' },
  '02': { gross: ['4,260,000', '19.8%'], ebit: ['829,600', '3.9%'], ebitda: ['1,129,600', '5.2%'], net: ['519,600', '2.4%'] },
  '03': { ocf: ['(670,400)', '—'], change: ['(870,400)', '—'], cash: ['329,600', '—'], fcf: ['(1,570,400)', '—'] },
  '04': { margin: ['2.4%', '—'], turnover: ['2.02', '—'], multiplier: ['3.21', '—'], roa: ['4.9%', '—'], roe: ['15.6%', '—'] },
  '05': { owc: ['6,500,000', '30.2%'], dso: ['81.3', '—'], dii: ['97.2', '—'], dpo: ['61.3', '—'], oc: ['178.5', '—'], ccc: ['117.2', '—'] },
  '06': { cm: ['4,179,600', '19.4%'], ebit: ['829,600', '3.9%'], dol: ['5.04', '—'], be: ['17,264,571', '—'], mos: ['4,275,429', '19.8%'] },
  '07': { ip: ['2.0%', '—'], pv: ['117,679', '—'], pstar: ['84.3%', '—'], exprev: ['94,143', '—'], ep: ['(5,016)', '—'] },
  '08': { vol: ['102,120', '—'], price: ['(159,900)', '—'], cost: ['(31,201)', '—'], total: ['(88,981)', '—'] },
  '09': { roi: ['18.0%', '—'], charge: ['180,000', '—'], ri: ['90,000', '—'], proi: ['13.0%', '—'], nroi: ['16.3%', '—'], pcharge: ['96,000', '—'], pri: ['8,000', '—'] },
  '10': { d: ['0.89', '—'], v4: ['577,171', '—'], v3: ['646,074', '—'], v2: ['707,595', '—'], v1: ['762,524', '—'], pv: ['632,997', '—'], pi: ['0.05', '—'], npv: ['32,997', '—'] },
  '11': { wd: ['58.1%', '—'], de: ['1.39', '—'], prem: ['6.0%', '—'], ra: ['11.0%', '—'], lev: ['4.2%', '—'], re: ['15.2%', '—'], cd: ['4.65', '—'], ce: ['6.35', '—'], wacc: ['11.0%', '—'] },
  '12': { tv: ['13,843,936', '—'], d: ['0.90', '—'], d2: ['0.81', '—'], d4: ['0.66', '—'], d5: ['0.59', '—'], tvpv: ['8,215,702', '—'], ev: ['11,495,240', '—'], de: ['0.72', '—'], lev: ['2.2%', '—'], re: ['13.2%', '—'], mb: ['1.84', '—'], eq: ['6,670,240', '—'] },
  '13': { fint: ['353,000', '—'], swapnet: ['0', '—'], int: ['397,000', '—'], cov: ['3.08', '—'], need: ['1,191,000', '—'], cap: ['407,920', '—'], brk: ['0.25', '—'], cushion: ['32,760', '—'] },
  '14': { rev: ['732,000', '—'], gp: ['80,000', '—'], deliv: ['10,800', '—'], ar: ['240,658', '—'], fin: ['19,253', '—'], loss: ['29,280', '—'], vpr: ['2.8%', '—'], value: ['20,667', '—'] },
  '15': { vat: ['45,000', '—'], inv: ['345,000', '—'], pdays: ['32.0', '—'], avg: ['3,945', '—'], cost: ['316', '—'] },
};
for (const f of fs.readdirSync(path.join(ROOT, 'content/units')).filter((n) => /^\d{2}\.calc\.json$/.test(n))) {
  const id = f.slice(0, 2);
  const cfg = JSON.parse(read(path.join(ROOT, 'content/units', f)));
  const values = Object.fromEntries(cfg.fields.map((x) => [x.id, x.value]));
  const exp = EXPECT[id];
  check(`الحاسبة ${id}: لها نتائج متوقعة في الفحص`, !!exp);
  if (!exp) continue;
  if (cfg.results) {
    const got = Object.fromEntries(computeResults(cfg.results, values).map((r) => [r.id, [r.display, fmtPct(r.margin)]]));
    const shown = Object.entries(exp).map(([k, [v, m]]) => `${cfg.results.find((r) => r.id === k)?.label} ${v} (${m})`).join('، ');
    check(`الحاسبة ${id}: ${shown}`, Object.entries(exp).every(([k, e]) => got[k]?.[0] === e[0] && got[k]?.[1] === e[1]), JSON.stringify(got));
  } else {
    const total = fmt(compute(cfg.fields, values));
    check(`الحاسبة ${id}: ${cfg.fields.map((x) => x.value.toLocaleString('en-US')).join(' / ')} ← ${total}`, total === exp.total, total);
  }
  const unitHtml = read(path.join(DIST, 'units', id, 'index.html'));
  check(`الحاسبة ${id}: معبأة بأرقام المثال`, cfg.fields.every((x) => unitHtml.includes(`value="${x.value.toLocaleString('en-US')}"`)));
}
{
  const { fmtRatio } = await import(pathToFileURL(path.join(DIST, 'assets/calc.js')).href);
  const r = computeResults([{ id: 'x', num: { a: 1 }, den: { b: 1 }, format: 'times' }], { a: 5, b: 0 });
  check('الحاسبة: نسبة مقامها صفر تعرض شرطة، و fmtRatio تنسّق المرات والنسب', r[0].value === null && r[0].display === '—' && fmtRatio(2.015, 'times') === '2.02' && fmtRatio(15.6, 'pct') === '15.6%');
}
{
  const r = computeResults([
    { id: 'a', num: { x: 1 }, den: { y: 1 }, scale: 365, format: 'days' },
    { id: 'b', num: { x: 1 }, den: { z: 1 }, scale: 365, format: 'days' },
    { id: 'c', of: { a: 1, b: -1 }, format: 'days' },
  ], { x: 100, y: 365, z: 0 });
  check('الحاسبة: أيام بمقياس 365، وتجميع النتائج، ومقام صفر يجعل المجموع شرطة', r[0].display === '100.0' && r[1].display === '—' && r[2].value === null && r[2].display === '—');
}
{
  const cfg = [
    { id: 'cm', terms: { r: 1, v: -1 } },
    { id: 'be', num: { f: 1 }, den: { cm: 1 }, mul: { r: 1 }, format: 'amount', denPositive: true },
    { id: 'mos', terms: { r: 1, be: -1 }, marginOf: 'r' },
  ];
  const a = computeResults(cfg, { r: 1000, v: 600, f: 200 });
  const z = computeResults(cfg, { r: 1000, v: 1000, f: 200 });
  const neg = computeResults(cfg, { r: 1000, v: 1200, f: 200 });
  check('الحاسبة: نتيجة تعتمد على نتيجة سابقة (mul و amount)، وهامش مساهمة صفر أو سالب يجعل التعادل والأمان شرطة', a[1].display === '500' && a[2].display === '500' && fmtPct(a[2].margin) === '50.0%' && z[1].display === '—' && z[2].value === null && z[2].display === '—' && z[2].margin === null && neg[1].display === '—' && neg[2].display === '—');
}
{
  const r = computeResults([
    { id: 'g', num: { k: 1 }, mul: { t: 1 }, scale: 0.5 },
    { id: 'v', num: { x: 1 }, den: { '1': 1, g: 1 }, format: 'amount' },
  ], { k: 2, t: 3, x: 400 });
  check('الحاسبة: نسبة بلا مقام تعطي حاصل الضرب، والمعرّف الرقمي ثابت (1 + نسبة)', r[0].value === 3 && r[1].display === '100');
}
check('الحاسبة: قراءة "300,000" و "(5,000)" و "-5,000"', parseNum('300,000') === 300000 && parseNum('(5,000)') === -5000 && parseNum('-5,000') === -5000);

// 7) الرئيسية
const home = read(path.join(DIST, 'index.html'));
check('الرئيسية: 15 بطاقة', count(home, /class="unit-card/g) === 15);
check(`الرئيسية: ${mdFiles.length} مفتوحة و ${15 - mdFiles.length} «قريباً»`, count(home, /<a class="unit-card"/g) === mdFiles.length && count(home, /soon-tag/g) === 15 - mdFiles.length);
check('الرئيسية: أسماء الوحدات الـ15', metaUnits.every((m) => home.includes(m.title.replace(/:/g, ':'))));
check('الرئيسية: لوحة التقدّم (مكتملة، متقنة، ساعات)', ['completed', 'mastered', 'hours'].every((k) => home.includes(`data-stat="${k}"`)));
function count(s, re) { return (s.match(re) || []).length; }

// 7ب) مشروع التخرج
const cpPage = path.join(DIST, 'capstone/index.html');
check('مشروع التخرج: الصفحة موجودة ورابطها في الرئيسية', fs.existsSync(cpPage) && home.includes('href="capstone/"'));
const cpHtml = fs.existsSync(cpPage) ? read(cpPage) : '';
check('مشروع التخرج: تنزيل النموذج والدليل أعلى الصفحة وأسفلها، والملفان موجودان',
  ['capstone-model.xlsx', 'capstone-guide.pdf'].every((f) => count(cpHtml, new RegExp(`href="${f.replace('.', '\\.')}"`, 'g')) === 2 && fs.existsSync(path.join(DIST, 'capstone', f))));
check('مشروع التخرج: المراحل التسع', count(cpHtml, /class="capstone-stage"/g) === 9);

// 7ج) ماذا تخرج به (الرئيسية)
check('الرئيسية: قسم «ماذا تخرج به» بخمس بطاقات قدرة', count(home, /class="oc-card"/g) === 5);
{
  const order = ['class="hero"', 'class="dashboard"', 'id="units-title"', 'id="cp-title"', 'class="outcomes"'].map((m) => home.indexOf(m));
  check('الرئيسية: الترتيب (المقدمة، ثم تقدّمك، ثم الوحدات، ثم مشروع التخرج، ثم ماذا تخرج به)', order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])));
}
{
  const refs = [...home.matchAll(/assets\/(tokens\.css|lesson-blocks\.css|site\.css|app\.js)\?v=([0-9a-f]{8})"/g)];
  const appJs = read(path.join(DIST, 'assets/app.js'));
  check('رمز الإصدار في روابط الملفات الأربعة وفي استيراد calc.js', refs.length === 4 && /from '\.\/calc\.js\?v=[0-9a-f]{8}';/.test(appJs));
}
check('الرئيسية: شريط التقدم بخمس عشرة خانة في أربعة مسارات', count(home, /class="pb-c"/g) === 15 && count(home, /class="pb-grp"/g) === 4
  && ['الفهم', 'الإدارة', 'القيادة', 'التطبيق'].every((t) => home.includes(`<span class="pb-gl">${t}</span>`)));
const ocNums = [...home.matchAll(/data-oc-num>(?:<span class="num">)?(\d+)</g)].map((m) => Number(m[1]));
check('الرئيسية: أرقام القسم (15 وحدة، و73 ساعة، و96 سؤالاً، و15 حالة قرار، و9 مراحل)', JSON.stringify(ocNums) === JSON.stringify([15, 73, 96, 15, 9]));

// 8) الهوية: لا ألوان خارج tokens.json
const siteCss = read(path.join(ROOT, 'src/site.css'));
check('site.css: لا ألوان مكتوبة (hex/rgb/hsl)', !/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(siteCss));
const tokensCss = read(path.join(DIST, 'assets/tokens.css'));
const tokens = JSON.parse(read(path.join(ROOT, 'design/tokens.json')));
check('tokens.css: كل ألوان tokens.json', tokens.color.tokens.every((t) => tokensCss.includes(`--${t.name}: ${t.value};`)));
check('lesson-blocks.css منسوخ كما هو', read(path.join(DIST, 'assets/lesson-blocks.css')) === read(path.join(ROOT, 'design/lesson-blocks.css')));
const usedVars = new Set([...(siteCss + read(path.join(ROOT, 'design/lesson-blocks.css'))).matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]));
const undef = [...usedVars].filter((v) => !tokensCss.includes(`--${v}:`));
check('كل متغير مستخدم معرّف في tokens.css', undef.length === 0, undef.join('، '));

// 9) البناء عام: ملف وحدة جديد (أول رقم غير مستخدم) يُنتج صفحته دون تعديل الكود
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-lab-'));
fs.cpSync(path.join(ROOT, 'content'), path.join(tmp, 'content'), { recursive: true });
// إن امتلأت الوحدات كلها، يُضاف إلى نسخة الاختبار وحدة رقمها التالي في units.json
let freeId = metaUnits.map((m) => m.id).find((i) => !mdFiles.includes(`${i}.md`));
if (!freeId) {
  freeId = String(metaUnits.length + 1).padStart(2, '0');
  fs.writeFileSync(path.join(tmp, 'content/units.json'), JSON.stringify([...metaUnits, { id: freeId, title: 'اختبار', slug: 'اختبار' }], null, 2));
}
fs.writeFileSync(path.join(tmp, 'content/units', `${freeId}.md`),
  read(path.join(ROOT, 'content/units/01.md')).replace(/^# .*$/m, `# الوحدة ${Number(freeId)}: اختبار`));
execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs'), `--content=${path.join(tmp, 'content')}`, `--public=${path.join(ROOT, 'public')}`, `--out=${path.join(tmp, 'dist')}`], { stdio: 'pipe' });
const p2 = path.join(tmp, 'dist/units', freeId, 'index.html');
check(`البناء عام: إضافة ${freeId}.md تنتج units/${freeId}/ وبطاقة مفتوحة`, fs.existsSync(p2) && read(path.join(tmp, 'dist/index.html')).includes(`href="units/${freeId}/"`) && textOf(read(p2)).includes('الدرس PDF قريباً'));
fs.rmSync(tmp, { recursive: true, force: true });

console.log(failed ? `\n${failed} فحص فشل` : '\nكل الفحوص نجحت');
process.exit(failed ? 1 : 0);
