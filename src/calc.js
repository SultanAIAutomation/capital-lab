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
 * مستويات متعددة (اختيارية في ملف الحاسبة): كل نتيجة مجموع حقول بإشاراتها في terms،
 * وهامشها = النتيجة ÷ الحقل marginOf × 100. يعيد [{id, value, margin}] و margin = null إن كان المقام صفراً.
 */
export function computeResults(results, values) {
  return results.map((r) => {
    const value = Object.entries(r.terms).reduce((s, [id, sign]) => {
      const v = values[id];
      return s + sign * (Number.isFinite(v) ? v : 0);
    }, 0);
    const base = r.marginOf ? values[r.marginOf] : NaN;
    const margin = Number.isFinite(base) && base !== 0 ? (value / base) * 100 : null;
    return { id: r.id, value, margin };
  });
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
