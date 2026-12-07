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

/** تنسيق محاسبي: فاصلة الآلاف، والسالب بين قوسين. */
export function fmt(n) {
  const s = Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return n < 0 ? `(${s})` : s;
}
