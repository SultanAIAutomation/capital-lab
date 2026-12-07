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

  // 5) التفاعل
  const qCount = count(html, /class="ex-q"/g);
  const exAns = count(md.split(/^### إجابات التمرين/m)[1]?.split(/^### /m)[0] ?? '', /^\d+\. /gm);
  check(`الوحدة ${id}: ${qCount} أسئلة تمرين، لكل منها إجابة مخفية (${exAns})`, qCount > 0 && qCount === exAns && count(html, /class="ex-solution" hidden/g) === qCount);
  check(`الوحدة ${id}: حالة القرار بخيارات ${count(html, /name="decision"/g)} وتبرير إلزامي وتحليل مخفي`,
    count(html, /name="decision"/g) >= 2 && html.includes('id="dec-why"') && html.includes('class="dec-analysis" hidden'));
  check(`الوحدة ${id}: «اشرحها» بحقل وزر نسخ`, html.includes('id="explain-text"') && html.includes('explain-copy'));
  check(`الوحدة ${id}: 4 مهام وتقييم 1–5`, count(html, /data-task=/g) === 4 && count(html, /name="rating"/g) === 5);
}

// 6) الحاسبة
const { compute, fmt, parseNum } = await import(pathToFileURL(path.join(DIST, 'assets/calc.js')).href);
const cfg = JSON.parse(read(path.join(ROOT, 'content/units/01.calc.json')));
const values = Object.fromEntries(cfg.fields.map((f) => [f.id, f.value]));
const total = compute(cfg.fields, values);
check(`الحاسبة: ${cfg.fields.map((f) => f.value.toLocaleString('en-US')).join(' / ')} ← ${fmt(total)}`, total === -160000 && fmt(total) === '(160,000)');
check('الحاسبة: قراءة "300,000" و "(5,000)" و "-5,000"', parseNum('300,000') === 300000 && parseNum('(5,000)') === -5000 && parseNum('-5,000') === -5000);
const unitHtml = read(path.join(DIST, 'units/01/index.html'));
check('الحاسبة: معبأة بأرقام المثال', cfg.fields.every((f) => unitHtml.includes(`value="${f.value.toLocaleString('en-US')}"`)));

// 7) الرئيسية
const home = read(path.join(DIST, 'index.html'));
check('الرئيسية: 15 بطاقة', count(home, /class="unit-card/g) === 15);
check(`الرئيسية: ${mdFiles.length} مفتوحة و ${15 - mdFiles.length} «قريباً»`, count(home, /<a class="unit-card"/g) === mdFiles.length && count(home, /soon-tag/g) === 15 - mdFiles.length);
check('الرئيسية: أسماء الوحدات الـ15', metaUnits.every((m) => home.includes(m.title.replace(/:/g, ':'))));
check('الرئيسية: لوحة التقدّم (مكتملة، متقنة، ساعات)', ['completed', 'mastered', 'hours'].every((k) => home.includes(`data-stat="${k}"`)));
function count(s, re) { return (s.match(re) || []).length; }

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

// 9) البناء عام: ملف 02.md جديد يُنتج صفحته دون تعديل الكود
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-lab-'));
fs.cpSync(path.join(ROOT, 'content'), path.join(tmp, 'content'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'content/units/02.md'),
  read(path.join(ROOT, 'content/units/01.md')).replace(/^# .*$/m, '# الوحدة 2: الربحية'));
execFileSync(process.execPath, [path.join(ROOT, 'scripts/build.mjs'), `--content=${path.join(tmp, 'content')}`, `--public=${path.join(ROOT, 'public')}`, `--out=${path.join(tmp, 'dist')}`], { stdio: 'pipe' });
const p2 = path.join(tmp, 'dist/units/02/index.html');
check('البناء عام: إضافة 02.md تنتج units/02/ وبطاقة مفتوحة', fs.existsSync(p2) && read(path.join(tmp, 'dist/index.html')).includes('href="units/02/"') && textOf(read(p2)).includes('الدرس PDF قريباً'));
fs.rmSync(tmp, { recursive: true, force: true });

console.log(failed ? `\n${failed} فحص فشل` : '\nكل الفحوص نجحت');
process.exit(failed ? 1 : 0);
