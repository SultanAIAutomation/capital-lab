// دوال الحاسبة: نقية بلا DOM لتُختبر في Node أيضاً.

const ARABIC_DIGITS = /[٠-٩]/g;

/** يحوّل نصاً مثل "300,000" أو "(160,000)" أو "-5,000" إلى رقم. يعيد NaN إن لم يكن رقماً. */
export function parseNum(input) {
  let s = String(input ?? '').trim()
    .replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[,\s٬]/g, '');
  if (s === '') return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/^[-−]/.test(s)) { neg = !neg; s = s.slice(1); }
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  const n = Number(s);
  return neg ? -n : n;
}

/** مجموع الحقول بإشاراتها: sign = 1 يُضاف، و -1 يُطرح. القيم غير الصالحة تُحسب صفراً. */
export function compute(fields, values) {
  return fields.reduce((sum, f) => {
    const v = values[f.id];
    return sum + f.sign * (Number.isFinite(v) ? v : 0);
  }, 0);
}

/**
 * مستويات متعددة (اختيارية في ملف الحاسبة). كل معرّف في terms أو num أو den أو mul أو of
 * يُقرأ من الحقول أولاً، ثم من نتيجة سابقة في القائمة نفسها. نتيجة سابقة قيمتها null تجعل ما يعتمد عليها null.
 * والمعرّف المكتوب رقماً (مثل "1") ثابت بقيمته، لصيغ مثل 1 + الفائدة.
 * - مجموع: terms = {id: إشارة}، والنتيجة مجموعها، وهامشها = النتيجة ÷ الحقل marginOf × 100.
 * - نسبة: num و den، والنتيجة = مجموع البسط ÷ مجموع المقام × scale (افتراضياً 1) × مجموع mul (اختياري).
 *   den اختياري: غيابه = 1، فتصير النتيجة حاصل ضرب (مثل الاحتمال × القيمة الحالية).
 *   format = "pct" (نسبة مئوية) أو "times" (مرات، بخانتين) أو "days" (أيام، بخانة) أو "amount" (مبلغ مقرّب).
 *   exact = true مع "amount": تُحفظ القيمة دون تقريب لما يعتمد عليها، ويُقرَّب العرض فقط (لسلاسل الخصم).
 *   المقام صفر يعطي null، وكذلك المقام السالب إن كان denPositive = true (مثل التعادل بهامش مساهمة سالب).
 * - تجميع نتائج: of = {معرّف نتيجة سابقة: إشارة}، مثل دورة النقد = أيام التحصيل + أيام المخزون − أيام السداد.
 * يعيد [{id, value, margin, display}]: display النص المعروض للنتيجة، و margin = null إن لم يوجد هامش.
 */
export function computeResults(results, values) {
  const done = {};
  const pick = (id) => {
    if (/^-?\d+(\.\d+)?$/.test(id)) return Number(id);
    if (id in values) return Number.isFinite(values[id]) ? values[id] : 0;
    return id in done ? done[id] : 0;
  };
  const sum = (terms) => {
    let s = 0;
    for (const [id, sign] of Object.entries(terms)) {
      const v = pick(id);
      if (v === null) return null;
      s += sign * v;
    }
    return s;
  };
  return results.map((r) => {
    let out;
    if (r.of) {
      const value = sum(r.of);
      out = { id: r.id, value, margin: null, display: fmtRatio(value, r.format) };
    } else if (r.num) {
      const n = sum(r.num), d = r.den ? sum(r.den) : 1, m = r.mul ? sum(r.mul) : 1;
      const q = n === null || d === null || m === null || d === 0 || (r.denPositive && d < 0) ? null : (n / d) * (r.scale ?? 1) * m;
      const value = q === null ? null : r.format === 'pct' ? q * 100 : r.format === 'amount' && !r.exact ? Math.round(q) : q;
      out = { id: r.id, value, margin: null, display: fmtRatio(value, r.format) };
    } else {
      const value = sum(r.terms);
      const base = r.marginOf ? values[r.marginOf] : NaN;
      const margin = value !== null && Number.isFinite(base) && base !== 0 ? (value / base) * 100 : null;
      out = { id: r.id, value, margin, display: value === null ? '—' : fmt(value) };
    }
    done[r.id] = out.value;
    return out;
  });
}

/** عرض النسبة: "pct" مثل 15.6% و (2.4%)، و "times" مثل 2.02 و (0.50)، و "days" مثل 117.2، و "amount" مثل 17,264,571. null يعرض شرطة. */
export function fmtRatio(v, format) {
  if (v === null || !Number.isFinite(v)) return '—';
  if (format === 'pct') return fmtPct(v);
  if (format === 'amount') return fmt(Math.round(v));
  const s = Math.abs(v).toFixed(format === 'days' ? 1 : 2);
  return v < 0 ? `(${s})` : s;
}

/** نسبة بخانة عشرية واحدة: 19.8% ، والسالبة بين قوسين (2.4%). */
export function fmtPct(p) {
  if (p === null || !Number.isFinite(p)) return '—';
  const s = Math.abs(p).toFixed(1) + '%';
  return p < 0 && Math.abs(p) >= 0.05 ? `(${s})` : s;
}

/** تنسيق محاسبي: فاصلة الآلاف، والسالب بين قوسين. */
export function fmt(n) {
  const s = Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return n < 0 ? `(${s})` : s;
}
