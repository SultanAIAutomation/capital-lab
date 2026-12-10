// مختبر رأس المال والقرار: الحفظ والتقدّم والتفاعل. بلا إطار عمل.
import { parseNum, compute, computeResults, fmt, fmtPct } from './calc.js';

const KEY = 'capital-lab:v1';
const TASK_KEYS = ['learn', 'practice', 'apply', 'review'];
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ---------- رسائل الخطأ ----------
function showError(msg) {
  const el = $('#save-error');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
}
function clearError() {
  const el = $('#save-error');
  if (el && el.dataset.kind !== 'load') el.hidden = true;
}

// ---------- التخزين ----------
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { version: 1, units: {} };
    const data = JSON.parse(raw);
    if (!isValid(data)) throw new Error('شكل غير صالح');
    return data;
  } catch (e) {
    showError('تعذّرت قراءة تقدّمك المحفوظ في هذا المتصفح. ما تكتبه الآن قد لا يُحفظ؛ استورد نسخة JSON سابقة إن كانت لديك.');
    const el = $('#save-error'); if (el) el.dataset.kind = 'load';
    return { version: 1, units: {} };
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    clearError();
    return true;
  } catch (e) {
    showError('فشل الحفظ: لم يُحفظ آخر تعديل في هذا المتصفح (قد تكون الذاكرة ممتلئة أو التخزين محظوراً). استخدم «تصدير JSON» أسفل الصفحة حتى لا تفقد عملك.');
    return false;
  }
}

function isValid(d) {
  return d && typeof d === 'object' && !Array.isArray(d) && d.units && typeof d.units === 'object' && !Array.isArray(d.units);
}

let state = load();

function unit(id) {
  const u = (state.units[id] ??= {});
  u.exercise ??= {};
  u.exercise.answers ??= [];
  u.exercise.revealed ??= [];
  u.exercise.grade ??= [];
  u.decision ??= { choice: null, why: '', revealed: false };
  u.explain ??= '';
  u.tasks ??= {};
  u.rating ??= 0;
  return u;
}

// ---------- المؤشران: الإكمال والإتقان منفصلان ----------
const isCompleted = (u) => !!u && TASK_KEYS.every((k) => u.tasks?.[k]);
const exerciseAllCorrect = (u, n) => n === 0 || Array.from({ length: n }, (_, i) => u?.exercise?.grade?.[i] === 'correct').every(Boolean);
const isMastered = (u, n) => !!u && Number(u.rating) >= 4 && exerciseAllCorrect(u, n);

// ---------- تصدير واستيراد ----------
function setupDataTools() {
  $$('[data-action="export"]').forEach((btn) => btn.addEventListener('click', () => {
    try {
      const blob = new Blob([JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `capital-lab-progress-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } catch (e) {
      showError('تعذّر تصدير الملف: ' + e.message);
    }
  }));

  $$('[data-action="import"]').forEach((input) => input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!isValid(data)) throw new Error('الملف ليس نسخة تقدّم من هذا الموقع.');
      if (!confirm('سيستبدل الاستيراد كل تقدّمك الحالي في هذا المتصفح. هل تريد المتابعة؟')) return;
      delete data.exportedAt;
      state = data;
      if (save()) location.reload();
    } catch (e) {
      showError('تعذّر الاستيراد: ' + (e instanceof SyntaxError ? 'الملف ليس JSON صالحاً.' : e.message));
    }
  }));
}

// ---------- الرئيسية ----------
function initHome() {
  let units = [];
  try { units = JSON.parse($('#units-data')?.textContent || '[]'); } catch { units = []; }
  let completed = 0, mastered = 0, hours = 0;
  for (const meta of units) {
    const u = state.units[meta.id];
    const c = isCompleted(u), m = isMastered(u, meta.exCount);
    if (c) { completed++; hours += meta.hours; }
    if (m) mastered++;
    const cb = $(`[data-card="${meta.id}"][data-badge="completed"]`); if (cb) cb.hidden = !c;
    const mb = $(`[data-card="${meta.id}"][data-badge="mastered"]`); if (mb) mb.hidden = !m;
    const cell = $(`[data-pb="${meta.id}"]`);
    if (cell) {
      cell.classList.toggle('is-mastered', m);
      cell.classList.toggle('is-completed', c && !m);
      const status = m ? 'متقنة' : (c ? 'مكتملة' : 'لم تُنجز');
      cell.setAttribute('aria-label', `${cell.dataset.label} · ${status}`);
      cell.title = `${cell.dataset.label} · ${status}`;
    }
  }
  $('[data-stat="completed"]').textContent = completed;
  $('[data-stat="mastered"]').textContent = mastered;
  $('[data-stat="hours"]').textContent = hours;
  const pbM = $('[data-stat="pb-mastered"]'), pbP = $('[data-stat="pb-pct"]');
  if (pbM) pbM.textContent = mastered;
  if (pbP) pbP.textContent = units.length ? Math.round(mastered / units.length * 100) : 0;
}

// ---------- صفحة الوحدة ----------
function initUnit() {
  const id = document.body.dataset.unit;
  const exCount = Number(document.body.dataset.exCount) || 0;
  const u = unit(id);

  const refreshStatus = () => {
    const c = isCompleted(u), m = isMastered(u, exCount);
    $('[data-badge="completed"]').hidden = !c;
    $('[data-badge="mastered"]').hidden = !m;
    $('[data-check="rating"]')?.classList.toggle('ok', Number(u.rating) >= 4);
    $('[data-check="exercise"]')?.classList.toggle('ok', exerciseAllCorrect(u, exCount));
  };

  // التمرين: الإجابة مخفية حتى يكتب المتعلم، ثم تصحيح ذاتي
  $$('.ex-q').forEach((li) => {
    const i = Number(li.dataset.q);
    const ta = $('.ex-answer', li), btn = $('.ex-reveal', li), sol = $('.ex-solution', li);
    const grades = $$('.btn-grade', li);
    ta.value = u.exercise.answers[i] ?? '';
    const syncBtn = () => { btn.disabled = !ta.value.trim(); };
    const showSol = () => { sol.hidden = false; btn.hidden = true; };
    const syncGrade = () => grades.forEach((g) => g.setAttribute('aria-pressed', String(u.exercise.grade[i] === g.dataset.grade)));
    syncBtn(); syncGrade();
    if (u.exercise.revealed[i]) showSol();
    ta.addEventListener('input', () => { u.exercise.answers[i] = ta.value; syncBtn(); save(); });
    btn.addEventListener('click', () => {
      if (!ta.value.trim()) return;
      u.exercise.revealed[i] = true; save(); showSol();
      $('.btn-grade', sol)?.focus();
    });
    grades.forEach((g) => g.addEventListener('click', () => {
      u.exercise.grade[i] = g.dataset.grade; save(); syncGrade(); refreshStatus();
    }));
  });

  // حالة القرار: اختيار ثم تبرير إلزامي ثم التحليل
  const dec = $('#decision');
  if (dec) {
    const radios = $$('input[name="decision"]', dec), why = $('#dec-why', dec);
    const btn = $('.dec-reveal', dec), analysis = $('.dec-analysis', dec);
    const ready = () => !!u.decision.choice && why.value.trim().length >= 15;
    const sync = () => { btn.disabled = !ready(); };
    radios.forEach((r) => {
      r.checked = r.value === u.decision.choice;
      r.addEventListener('change', () => { u.decision.choice = r.value; save(); sync(); });
    });
    why.value = u.decision.why ?? '';
    why.addEventListener('input', () => { u.decision.why = why.value; save(); sync(); });
    const show = () => { analysis.hidden = false; btn.hidden = true; };
    if (u.decision.revealed && ready()) show();
    btn.addEventListener('click', () => { if (!ready()) return; u.decision.revealed = true; save(); show(); analysis.focus?.(); });
    sync();
  }

  // اشرحها بكلماتك: حفظ تلقائي ونسخ
  const ex = $('#explain');
  if (ex) {
    const ta = $('#explain-text', ex), status = $('.explain-status', ex), copyBtn = $('.explain-copy', ex);
    ta.value = u.explain ?? '';
    let t;
    ta.addEventListener('input', () => {
      u.explain = ta.value;
      clearTimeout(t);
      t = setTimeout(() => { status.textContent = save() ? 'حُفظ تلقائياً' : 'لم يُحفظ'; }, 400);
    });
    copyBtn.addEventListener('click', async () => {
      const q = $('.explain-q', ex).innerText.trim();
      const title = $('h3', ex).innerText.trim();
      const text = `اشرحها بكلماتك — ${title}\n${q}\n\nإجابتي:\n${ta.value.trim()}`;
      const done = 'نُسخ السؤال وإجابتك. الصقه حيث تريد المراجعة.';
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = done;
        return;
      } catch { /* نجرب الطريقة القديمة */ }
      const tmp = document.createElement('textarea');
      tmp.value = text;
      tmp.setAttribute('readonly', '');
      tmp.style.position = 'fixed'; tmp.style.opacity = '0';
      document.body.append(tmp);
      tmp.select();
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { copied = false; }
      tmp.remove();
      if (copied) { status.textContent = done; return; }
      ta.focus(); ta.select();
      status.textContent = 'تعذّر النسخ التلقائي. إجابتك محددة الآن، انسخها بـ Ctrl+C.';
    });
  }

  // الحاسبة
  $$('.calc').forEach(initCalc);

  // المهام والتقييم
  $$('[data-task]').forEach((cb) => {
    cb.checked = !!u.tasks[cb.dataset.task];
    cb.addEventListener('change', () => { u.tasks[cb.dataset.task] = cb.checked; save(); refreshStatus(); });
  });
  $$('input[name="rating"]').forEach((r) => {
    r.checked = Number(r.value) === Number(u.rating);
    r.addEventListener('change', () => { u.rating = Number(r.value); save(); refreshStatus(); });
  });
  refreshStatus();
}

function initCalc(root) {
  const cfg = JSON.parse(root.dataset.calc);
  const inputs = Object.fromEntries(cfg.fields.map((f) => [f.id, $(`#calc-${f.id}`, root)]));
  const out = $('.calc-out', root), outWhy = $('.calc-result-why', root);

  const update = () => {
    const values = {};
    for (const f of cfg.fields) {
      const v = parseNum(inputs[f.id].value);
      const bad = Number.isNaN(v);
      inputs[f.id].setAttribute('aria-invalid', String(bad));
      values[f.id] = bad ? 0 : v;
      const why = $(`[data-why="${f.id}"]`, root);
      const effect = f.sign * values[f.id];
      const msg = bad ? 'أدخل رقماً صحيحاً.' : values[f.id] > 0 ? f.up : values[f.id] < 0 ? f.down : f.zero;
      why.innerHTML = '';
      if (f.sign === 0) { why.append(msg); continue; } // حقل مدخل لنسبة: لا يُجمع ولا يُطرح
      const eff = document.createElement('span');
      eff.className = 'num calc-effect' + (effect < 0 ? ' loss' : effect > 0 ? ' gain' : '');
      eff.textContent = (effect > 0 ? '+' : effect < 0 ? '−' : '') + Math.abs(effect).toLocaleString('en-US');
      why.append(eff, ' ', msg);
    }
    let total = compute(cfg.fields, values);
    if (cfg.results) {
      // مستويات متعددة: كل مستوى بقيمته وهامشه، والأخير هو النتيجة الرئيسية
      const res = computeResults(cfg.results, values);
      for (const r of res) {
        const o = $(`[data-out="${r.id}"]`, root), m = $(`[data-margin="${r.id}"]`, root);
        o.textContent = r.display;
        o.classList.toggle('loss', r.value !== null && r.value < 0);
        if (m) {
          m.textContent = fmtPct(r.margin);
          m.classList.toggle('loss', r.margin !== null && r.margin < 0);
        }
      }
      total = res.at(-1).value ?? 0;
    } else {
      out.textContent = fmt(total);
      out.classList.toggle('loss', total < 0);
      out.classList.toggle('gain', total > 0);
    }
    outWhy.textContent = total < 0 ? cfg.resultNegative : total > 0 ? cfg.resultPositive : '';
  };

  Object.values(inputs).forEach((inp) => {
    inp.addEventListener('input', update);
    inp.addEventListener('blur', () => {
      const v = parseNum(inp.value);
      if (!Number.isNaN(v)) inp.value = v < 0 ? '-' + Math.abs(v).toLocaleString('en-US') : v.toLocaleString('en-US');
    });
  });
  $('.calc-reset', root).addEventListener('click', () => {
    cfg.fields.forEach((f) => { inputs[f.id].value = Number(f.value).toLocaleString('en-US'); });
    update();
  });
  update();
}

// ---------- البدء ----------
setupDataTools();
if (document.body.dataset.page === 'home') initHome();
if (document.body.dataset.page === 'unit') initUnit();
