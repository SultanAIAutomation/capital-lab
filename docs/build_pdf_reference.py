"""يبني ملف PDF لوحدة من وثيقتها المرجعية بهوية مختبر رأس المال والقرار.
الاستخدام: python3 build_pdf.py <unit.md> <out.pdf> <unit_no>

التجهيز مرة واحدة في كل جلسة (الخطوط من npm، ومكتبة markdown):
  mkdir -p /home/claude/fonts && cd /home/claude/fonts
  npm pack @fontsource/ibm-plex-sans-arabic @fontsource/ibm-plex-mono
  for f in *.tgz; do tar xzf $f && mv package ${f%.tgz}; done
  pip install --break-system-packages markdown
يحتاج google-chrome للطباعة إلى PDF.
"""
import re, sys, html, base64, subprocess, pathlib, markdown

SRC, OUT, UNIT_NO = sys.argv[1], sys.argv[2], int(sys.argv[3])
FONTS = pathlib.Path('/home/claude/fonts')
text = pathlib.Path(SRC).read_text(encoding='utf-8')

def font_face(family, path, weight):
    b64 = base64.b64encode(pathlib.Path(path).read_bytes()).decode()
    return f"@font-face{{font-family:'{family}';src:url(data:font/woff2;base64,{b64}) format('woff2');font-weight:{weight};}}"

ar = FONTS / 'fontsource-ibm-plex-sans-arabic-5.2.5/files' if (FONTS / 'fontsource-ibm-plex-sans-arabic-5.2.5').exists() else next(FONTS.glob('*sans-arabic*/files'))
mo = next(FONTS.glob('*mono*/files'))
faces = ''.join(
    [font_face('Plex Arabic', ar / f'ibm-plex-sans-arabic-arabic-{w}-normal.woff2', w) for w in (400, 600, 700)] +
    [font_face('Plex Arabic', ar / f'ibm-plex-sans-arabic-latin-{w}-normal.woff2', w) for w in (400, 600, 700)] +
    [font_face('Plex Mono', mo / f'ibm-plex-mono-latin-{w}-normal.woff2', w) for w in (400, 500, 600, 700)])

def md(s):
    ls=s.split('\n'); o=[]
    for l in ls:
        starts=re.match(r'^(\s*[-*] |\s*\d+\. |\|)', l)
        if starts and o and o[-1].strip() and not re.match(r'^(\s*[-*] |\s*\d+\. |\|)', o[-1]):
            o.append('')
        o.append(l)
    return markdown.markdown('\n'.join(o), extensions=['tables', 'sane_lists'])

TAGS = {'مفهوم': ('concept', 'مفهوم'), 'معادلة': ('formula', 'معادلة'), 'مثال': ('example', 'مثال محلول'),
        'خطأ': ('mistake', 'خطأ شائع'), 'تمرين': ('exercise', 'تمرين'), 'قرار': ('decision', 'حالة قرار'),
        'اشرحها': ('explain', 'اشرحها بكلماتك')}

def render_block(kind, title, body):
    cls, label = TAGS[kind]
    if cls == 'formula':
        lines = [l for l in body.strip().split('\n') if l.strip()]
        arabic, eng = lines[0], (lines[1] if len(lines) > 1 else '')
        note = ''.join(f'<div class="fnote">{html.escape(n)}</div>' for n in lines[2:])
        return (f'<div class="blk formula"><span class="tag">{label}</span><div class="ftitle">{html.escape(title)}</div>'
                f'<div class="eq">{html.escape(arabic)}</div><div class="eqen" dir="ltr">{html.escape(eng)}</div>{note}</div>')
    return f'<div class="blk {cls}"><span class="tag">{label}</span><h4>{html.escape(title)}</h4>{md(body)}</div>'

# استخراج الكتل وتحويل الباقي
out, buf, i = [], [], 0
lines = text.split('\n')
while i < len(lines):
    m = re.match(r'^::: (\S+) \| (.+)$', lines[i])
    if m:
        out.append(md('\n'.join(buf))); buf = []
        body = []; i += 1
        while lines[i].strip() != ':::':
            body.append(lines[i]); i += 1
        out.append(render_block(m.group(1), m.group(2), '\n'.join(body)))
    elif lines[i].strip() == '---':
        pass
    else:
        buf.append(lines[i])
    i += 1
out.append(md('\n'.join(buf)))
body = '\n'.join(out)

# العنوان وبيانات الغلاف
title_m = re.search(r'<h1>(.*?)</h1>', body)
full_title = title_m.group(1); body = body.replace(title_m.group(0), '', 1)
short_title = full_title.split(':', 1)[1].strip() if ':' in full_title else full_title
# اسم المسار من جدول «بيانات الوحدة» (مثل «الثاني: الإدارة»)، وإلا فالمسار الأول
path_m = re.search(r'^\| المسار \| (.+?) \|', text, re.M)
track = path_m.group(1).strip() if path_m else 'الأول: الفهم'

# فواصل الصفحات: الدرس يبدأ بصفحة، والإجابات بصفحة
body = body.replace('<h2>الدرس</h2>', '<h2 class="pb">الدرس</h2>')
body = body.replace('<h2>الإجابات والتحليل</h2>', '<h2 class="pb">الإجابات والتحليل</h2>')
body = body.replace('<h2>مثال محلول', '<h2 class="pb">مثال محلول')

# الأرقام في الجداول: اتجاه من اليسار لليمين
num_re = re.compile(r'<td>((?:<strong>)?\(?[\d,\.]+%?\)?(?:</strong>)?)</td>')
body = num_re.sub(r'<td class="num">\1</td>', body)
# عزل النص اللاتيني داخل الجمل العربية حتى لا ينقلب ترتيبه.
# النص يُفك ترميزه أولاً (&amp; ← &) ثم يُعاد ترميزه، حتى لا يقطع العزل رمزاً مثل &amp;
# فيظهر «P&L» مقلوباً «&L;P» (اكتُشف في الوحدة 1، 12 ديسمبر).
LATIN = re.compile(r"([A-Za-zΔ][A-Za-zΔ0-9&'’ .,/\-]*[A-Za-z0-9])")
def iso(seg):
    parts = LATIN.split(html.unescape(seg))
    return ''.join((f'<bdi dir="ltr">{html.escape(p, quote=False)}</bdi>' if k % 2 else html.escape(p, quote=False))
                   for k, p in enumerate(parts))
body = re.sub(r'>([^<]+)<', lambda m: '>' + (iso(m.group(1)) if re.search('[؀-ۿ]', m.group(1)) else m.group(1)) + '<', body)

cover = f'''<section class="cover">
 <div class="band"><div class="b1"></div><div class="b2"></div><div class="b3"></div><div class="b4"></div></div>
 <div class="ctext">
  <div class="lab">مختبر رأس المال والقرار</div>
  <div class="unit">الوحدة {UNIT_NO}</div>
  <h1>{short_title}</h1>
  <div class="sub">درس للقراءة والمراجعة · المسار {track}</div>
 </div>
 <div class="cfoot">سلطان العمري · للتعلم الشخصي · ديسمبر 2026</div>
</section>'''

css = faces + f'''
@page {{ size: A4; margin: 24mm 20mm 20mm 20mm;
  @top-right {{ content: "مختبر رأس المال والقرار"; font: 700 8.5pt 'Plex Arabic'; color: #1f3a5f; border-bottom: 1.2pt solid #1f3a5f; vertical-align: bottom; padding-bottom: 3mm; }}
  @top-left {{ content: "الوحدة {UNIT_NO} · {short_title}"; font: 600 8.5pt 'Plex Arabic'; color: #566173; border-bottom: 1.2pt solid #1f3a5f; vertical-align: bottom; padding-bottom: 3mm; }}
  @bottom-right {{ content: "سلطان العمري · للتعلم الشخصي"; font: 400 8pt 'Plex Arabic'; color: #566173; }}
  @bottom-left {{ content: counter(page) " / " counter(pages); font: 500 8pt 'Plex Mono'; color: #566173; }}
}}
@page :first {{ margin: 0; @top-right {{content:none;border:0}} @top-left {{content:none;border:0}} @bottom-right {{content:none}} @bottom-left {{content:none}} }}
* {{ box-sizing: border-box; }}
html {{ direction: rtl; }}
body {{ margin:0; font-family: 'Plex Arabic', sans-serif; font-size: 11.5pt; line-height: 1.75; color: #1c2430; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
bdi {{ font-family: 'Plex Arabic'; }}
body::before {{ content: "0123456789 /"; font: 500 8pt 'Plex Mono'; visibility: hidden; position: absolute; top: 0; left: 0; }}  /* يحمّل خط أرقام الصفحات قبل الطباعة */
.cover {{ height: 297mm; width: 210mm; background: #f7f5f0; position: relative; break-after: page; overflow: hidden; }}
.band {{ position:absolute; top:0; right:0; left:0; height: 92mm; }}
.band div {{ position:absolute; top:-6mm; border-radius: 3mm; }}
.b1 {{ right: 14mm; width: 92mm; height: 98mm; background:#1f3a5f; }}
.b2 {{ right: 110mm; width: 40mm; height: 98mm; background:#0f6b63; }}
.b3 {{ right: 154mm; width: 42mm; height: 60mm; background:#f2c14e; }}
.b4 {{ right: 154mm; width: 42mm; height: 34mm; top: 58mm !important; background:#e8f0f8; }}
.b1::after {{ content:""; position:absolute; left:6mm; right:6mm; top:70mm; height:1.6mm; border-top:.5mm solid #f7f5f0; border-bottom:.5mm solid #f7f5f0; }}
.ctext {{ position:absolute; top: 120mm; right: 20mm; left: 20mm; }}
.lab {{ font-weight:700; color:#0f6b63; font-size: 13pt; }}
.unit {{ font-weight:700; color:#1f3a5f; font-size: 15pt; margin-top: 6mm; }}
.cover h1 {{ font-size: 34pt; line-height: 1.3; margin: 2mm 0 4mm; color:#1c2430; }}
.sub {{ color:#566173; font-size: 12pt; }}
.cfoot {{ position:absolute; bottom: 16mm; right: 20mm; color:#566173; font-size: 9.5pt; }}
h2 {{ font-size: 18pt; color:#1f3a5f; margin: 8mm 0 3mm; line-height:1.4; break-after: avoid; }}
h2.pb {{ break-before: page; margin-top: 0; }}
h3 {{ font-size: 13.5pt; color:#1c2430; margin: 7mm 0 2.5mm; break-after: avoid; }}
h4 {{ font-size: 12pt; margin: 1.5mm 0 1.5mm; line-height:1.5; }}
p {{ margin: 0 0 2.5mm; }}
p:has(+ table), p:has(+ ul), p:has(+ ol) {{ break-after: avoid; }}
ul, ol {{ margin: 0 0 2.5mm; padding-right: 6mm; padding-left: 0; }}
li {{ margin-bottom: 1mm; }}
table {{ width: 100%; border-collapse: collapse; margin: 2mm 0 4mm; font-size: 10pt; line-height: 1.55; break-inside: avoid; background:#fff; }}
th {{ text-align: right; white-space: nowrap; color:#1f3a5f; border-bottom: 1.4pt solid #1f3a5f; padding: 1.6mm 2.2mm; font-weight:700; }}
td:first-child {{ white-space: nowrap; }}
td {{ border-bottom: .5pt solid #c9c2b2; padding: 1.5mm 2.2mm; vertical-align: top; }}
td.num {{ direction: ltr; text-align: right; font-family: 'Plex Mono'; font-size: 9.6pt; white-space: nowrap; }}
tr:has(strong) td {{ border-top: 1pt solid #1c2430; }}
.blk {{ border-radius: 2.5mm; padding: 4mm 5mm; margin: 0 0 5mm; break-inside: avoid; }}
.blk .tag {{ display:inline-block; font-size: 8.5pt; font-weight:700; background:#fff; border-radius: 1mm; padding: 0 2.5mm; line-height: 1.8; }}
.concept {{ background:#e8f0f8; }} .concept .tag {{ color:#1f4e79; }}
.example {{ background:#e7f3ec; break-inside: auto; }} .example .tag {{ color:#1d5c3a; }}
.mistake {{ background:#fdf1dc; }} .mistake .tag {{ color:#8a4b00; }}
.decision {{ background:#f8ebe5; }} .decision .tag {{ color:#8c3b22; }}
.exercise {{ background:#ffffff; border: .8pt solid #c9c2b2; }} .exercise .tag {{ color:#1f3a5f; background:#e8f0f8; }}
.explain {{ background:#ffffff; border: .8pt dashed #1f3a5f; }} .explain .tag {{ color:#1f3a5f; background:#e8f0f8; }}
.explain::after {{ content:""; display:block; height: 38mm; margin-top: 3mm; background: repeating-linear-gradient(to bottom, transparent 0 7.4mm, #c9c2b2 7.4mm 7.7mm); }}
.formula {{ background:#1f3a5f; color:#fff; }}
.formula .tag {{ background: rgba(255,255,255,.16); color:#fff; }}
.formula .ftitle {{ font-size: 10pt; opacity:.85; margin-top: 1mm; }}
.formula .eq {{ font-size: 13.5pt; font-weight: 600; margin: 1.5mm 0 1mm; }}
.formula .eq bdi, .formula .eq {{ color:#fff; }}
.formula .eqen {{ font-family: 'Plex Mono'; font-size: 9.5pt; text-align: left; color:#f2c14e; }}
.blk table {{ margin-bottom: 3mm; }}
.formula .fnote {{ margin-top: 2.5mm; padding-top: 2mm; border-top: .6pt solid rgba(255,255,255,.35); font-size: 10pt; line-height: 1.7; color:#fff; }}
'''

doc = f'<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>{full_title}</title><style>{css}</style></head><body>{cover}<main>{body}</main></body></html>'
html_path = pathlib.Path(OUT).with_suffix('.html')
html_path.write_text(doc, encoding='utf-8')
subprocess.run(['google-chrome', '--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer',
                f'--print-to-pdf={OUT}', str(html_path)], check=True, capture_output=True)
print('built', OUT)
