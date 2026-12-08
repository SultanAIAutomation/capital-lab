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
 * مستويات متعددة (اختيارية في ملف الحاسبة). نوعان من النتائج:
 * - مجموع: terms = {id: إشارة}، والنتيجة مجموع الحقول بإشاراتها، وهامشها = النتيجة ÷ الحقل marginOf × 100.
 * - نسبة: num و den، كل منهما {id: إشارة}، والنتيجة = مجموع البسط ÷ مجموع المقام،
 *   وformat = "pct" (نسبة مئوية) أو "times" (مرات، بخانتين عشريتين). المقام صفر يعطي null.
 * يعيد [{id, value, margin, display}]: display النص المعروض للنتيجة، و margin = null إن لم يوجد هامش.
 */
export function computeResults(results, values) {
  const sum = (terms) => Object.entries(terms).reduce((s, [id, sign]) => {
    const v = values[id];
    return s + sign * (Number.isFinite(v) ? v : 0);
  }, 0);
  return results.map((r) => {
    if (r.num && r.den) {
      const d = sum(r.den);
      const q = d !== 0 ? sum(r.num) / d : null;
      const value = q === null ? null : r.format === 'pct' ? q * 100 : q;
      return { id: r.id, value, margin: null, display: fmtRatio(value, r.format) };
    }
    const value = sum(r.terms);
    const base = r.marginOf ? values[r.marginOf] : NaN;
    const margin = Number.isFinite(base) && base !== 0 ? (value / base) * 100 : null;
    return { id: r.id, value, margin, display: fmt(value) };
  });
}

/** عرض النسبة: "pct" مثل 15.6% و (2.4%)، و "times" مثل 2.02 و (0.50). null يعرض شرطة. */
export function fmtRatio(v, format) {
  if (v === null || !Number.isFinite(v)) return '—';
  if (format === 'pct') return fmtPct(v);
  const s = Math.abs(v).toFixed(2);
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
