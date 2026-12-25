/* ==========================================================================
   معامل النور للتحاليل الطبية — نظام النتائج (نسخة المعاينة)
   كل البيانات محلية على جهاز المعمل (IndexedDB). مفيش أي سيرفر ولا خدمة مدفوعة.
   الكود مكتوب ES5 عشان يشتغل على أندرويد القديم والحديث وSafari على الآيفون.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------- الإعدادات (تتغير من هنا بس) ---------------- */
  var CFG = {
    labName: 'معامل النور للتحاليل الطبية',
    labTag: 'وأمراض الدم',
    siteUrl: 'https://salah-labapp.github.io/alnour-site/',
    resultsUrl: 'https://salah-labapp.github.io/results-preview/#/patient',
    appUrl: 'https://salah-labapp.github.io/alnour-patients/',
    phone: '01559044096',
    version: '1.0 — معاينة 25 ديسمبر 2026',
    branches: [
      'المنصورة — جيهان',
      'المنصورة — الدراسات (شارع عبده معروف)',
      'مدينة مبارك — مجمع الشهداء الخيري',
      'ميت فارس',
      'بني عبيد',
      'أويش الحجر'
    ]
  };

  /* ---------------- أدوات مساعدة ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (txt != null) { n.textContent = txt; }
    return n;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  var MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  /* الوقت دايماً 12 ساعة: صباحًا / ظهرًا / مساءً — أرقام لاتينية */
  function periodOf(h) {
    if (h < 12) { return 'صباحًا'; }
    if (h < 13) { return 'ظهرًا'; }
    return 'مساءً';
  }
  function fmtTime(ts) {
    var d = new Date(ts), h = d.getHours(), h12 = h % 12;
    if (h12 === 0) { h12 = 12; }
    return h12 + ':' + pad2(d.getMinutes()) + ' ' + periodOf(h);
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }
  function fmtDateTime(ts) { return fmtDate(ts) + ' — ' + fmtTime(ts); }
  function fmtSize(b) {
    if (!b) { return '—'; }
    if (b < 1024) { return b + ' بايت'; }
    if (b < 1048576) { return Math.round(b / 1024) + ' كيلوبايت'; }
    return (Math.round((b / 1048576) * 10) / 10) + ' ميجابايت';
  }
  /* توحيد رقم الموبايل المصري: 01000000001 = +201000000001 = 00201000000001 */
  function normPhone(p) {
    var d = String(p == null ? '' : p).replace(/[^0-9]/g, '');
    if (d.indexOf('0020') === 0) { d = d.slice(4); d = '0' + d; }
    else if (d.indexOf('20') === 0 && d.length >= 12) { d = '0' + d.slice(2); }
    return d;
  }
  function intlPhone(p) {
    var d = normPhone(p);
    return d.charAt(0) === '0' ? '20' + d.slice(1) : d;
  }
  function normCode(c) { return String(c == null ? '' : c).replace(/[\s\-_]/g, '').trim(); }
  function validPhone(p) { return /^01[0-9]{9}$/.test(normPhone(p)); }
  function nowMs() { return new Date().getTime(); }

  function download(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { document.body.removeChild(a); URL.revokeObjectURL(url); }, 4000);
  }

  /* ---------------- التخزين: IndexedDB على الجهاز ---------------- */
  var Store = (function () {
    var DB = 'alnour_results_v1', STORE = 'codes';
    var db = null, memory = {}, useIdb = false, opened = false, waiting = [];

    function open(cb) {
      if (opened) { cb(); return; }
      waiting.push(cb);
      if (typeof indexedDB === 'undefined') { finish(); return; }
      var req;
      try { req = indexedDB.open(DB, 1); } catch (e) { finish(); return; }
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        if (!d.objectStoreNames.contains(STORE)) { d.createObjectStore(STORE, { keyPath: 'code' }); }
      };
      req.onsuccess = function (e) { db = e.target.result; useIdb = true; finish(); };
      req.onerror = function () { useIdb = false; finish(); };
      req.onblocked = function () { useIdb = false; finish(); };
    }
    function finish() {
      opened = true;
      var list = waiting; waiting = [];
      for (var i = 0; i < list.length; i++) { try { list[i](); } catch (err) { } }
    }
    function get(code, cb) {
      open(function () {
        if (!useIdb) { cb(memory[code] || null); return; }
        var t, req;
        try { t = db.transaction(STORE, 'readonly'); req = t.objectStore(STORE).get(code); }
        catch (e) { cb(memory[code] || null); return; }
        req.onsuccess = function () { cb(req.result || null); };
        req.onerror = function () { cb(memory[code] || null); };
      });
    }
    function put(rec, cb) {
      open(function () {
        memory[rec.code] = rec;
        if (!useIdb) { if (cb) { cb(); } return; }
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).put(rec);
        t.oncomplete = function () { if (cb) { cb(); } };
        t.onerror = function () { if (cb) { cb(); } };
      });
    }
    function del(code, cb) {
      open(function () {
        delete memory[code];
        if (!useIdb) { if (cb) { cb(); } return; }
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).delete(code);
        t.oncomplete = function () { if (cb) { cb(); } };
        t.onerror = function () { if (cb) { cb(); } };
      });
    }
    function all(cb) {
      open(function () {
        if (!useIdb) {
          var arr = [], k;
          for (k in memory) { if (memory.hasOwnProperty(k)) { arr.push(memory[k]); } }
          cb(arr); return;
        }
        var t = db.transaction(STORE, 'readonly');
        var req = t.objectStore(STORE).getAll();
        req.onsuccess = function () { cb(req.result || []); };
        req.onerror = function () { cb([]); };
      });
    }
    function clear(cb) {
      open(function () {
        memory = {};
        if (!useIdb) { if (cb) { cb(); } return; }
        var t = db.transaction(STORE, 'readwrite');
        t.objectStore(STORE).clear();
        t.oncomplete = function () { if (cb) { cb(); } };
        t.onerror = function () { if (cb) { cb(); } };
      });
    }
    return { open: open, get: get, put: put, del: del, all: all, clear: clear, usingIdb: function () { return useIdb; } };
  })();

  /* ---------------- بيانات تجريبية (وهمية بالكامل) ---------------- */
  function miniPdf(title) {
    var objs = [], stream = 'BT /F1 18 Tf 50 780 Td (' + title + ') Tj ET';
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
    objs[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
    objs[5] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
    var out = '%PDF-1.4\n', offsets = [], i;
    for (i = 1; i <= 5; i++) { offsets[i] = out.length; out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
    var xref = out.length;
    out += 'xref\n0 6\n0000000000 65535 f \n';
    for (i = 1; i <= 5; i++) { out += ('0000000000' + offsets[i]).slice(-10) + ' 00000 n \n'; }
    out += 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
    return out;
  }

  var DEMO_FILES = [
    { path: 'demo-1.pdf', name: 'صورة دم كاملة.pdf' },
    { path: 'demo-2.pdf', name: 'سكر صائم وتراكمي.pdf' },
    { path: 'demo-3.pdf', name: 'وظائف كبد.pdf' },
    { path: 'demo-4.pdf', name: 'وظائف كلى.pdf' },
    { path: 'demo-5.pdf', name: 'دهون الدم.pdf' }
  ];

  var DEMO_CASES = [
    { code: '1001', phone: '01000000001', name: 'محمد أحمد السيد', branch: 3, files: [0, 1, 2, 3, 4], status: 'ready', hoursAgo: 3 },
    { code: '1002', phone: '01000000002', name: 'سارة إبراهيم عبد الله', branch: 0, files: [], status: 'pending', hoursAgo: 1 },
    { code: '1003', phone: '01000000003', name: 'عبد الرحمن يوسف حسن', branch: 4, files: [0, 1], status: 'ready', hoursAgo: 26 },
    { code: '1004', phone: '01000000004', name: 'هدى محمود السيد', branch: 1, files: [], status: 'pending', hoursAgo: 0.4 },
    { code: '1005', phone: '01000000005', name: 'كريم مصطفى فتحي', branch: 5, files: [2], status: 'ready', hoursAgo: 50 },
    { code: '1006', phone: '01000000006', name: 'نجوى سمير رزق', branch: 2, files: [3, 4, 0], status: 'ready', hoursAgo: 8 }
  ];

  function loadDemoBlobs(cb) {
    var out = [], left = DEMO_FILES.length;
    function done() { left--; if (left <= 0) { cb(out); } }
    function fallback(i) {
      return new Blob([miniPdf('Al-Nour Labs - demo result ' + (i + 1))], { type: 'application/pdf' });
    }
    for (var i = 0; i < DEMO_FILES.length; i++) {
      (function (idx) {
        var xhr = new XMLHttpRequest();
        try { xhr.open('GET', DEMO_FILES[idx].path, true); xhr.responseType = 'arraybuffer'; } catch (e) { out[idx] = fallback(idx); done(); return; }
        xhr.onload = function () {
          if (xhr.status >= 200 && xhr.status < 300 && xhr.response && xhr.response.byteLength > 500) {
            out[idx] = new Blob([xhr.response], { type: 'application/pdf' });
          } else { out[idx] = fallback(idx); }
          done();
        };
        xhr.onerror = function () { out[idx] = fallback(idx); done(); };
        try { xhr.send(); } catch (e) { out[idx] = fallback(idx); done(); }
      })(i);
    }
  }

  function seedDemo(cb) {
    loadDemoBlobs(function (blobs) {
      var now = nowMs(), list = DEMO_CASES.slice(0), pending = list.length;
      function one() { pending--; if (pending === 0) { cb(); } }
      for (var i = 0; i < list.length; i++) {
        (function (c) {
          var ts = now - Math.round(c.hoursAgo * 3600000);
          var rec = {
            code: c.code, phone: c.phone, name: c.name,
            branch: CFG.branches[c.branch] || '', status: c.status,
            createdAt: ts, updatedAt: ts, files: []
          };
          for (var k = 0; k < c.files.length; k++) {
            var fi = c.files[k];
            rec.files.push({
              id: 'f' + (k + 1) + '-' + ts, name: DEMO_FILES[fi].name,
              size: blobs[fi] ? blobs[fi].size : 0, addedAt: ts + (k + 1) * 60000,
              blob: blobs[fi]
            });
          }
          Store.put(rec, one);
        })(list[i]);
      }
    });
  }

  function seedIfEmpty(cb) {
    Store.all(function (rows) {
      if (rows && rows.length) { cb(false); return; }
      seedDemo(function () { cb(true); });
    });
  }

  /* ---------------- التوجيه ---------------- */
  var POLL = null;
  function stopPoll() { if (POLL) { clearInterval(POLL); POLL = null; } }
  function route() {
    var h = (location.hash || '#/').replace(/^#/, '');
    if (!h) { h = '/'; }
    return h;
  }
  function setActive(r) {
    var links = document.querySelectorAll('#tabs a'), i;
    for (i = 0; i < links.length; i++) {
      var lr = links[i].getAttribute('data-route');
      if (lr === r) { links[i].className = 'on'; } else { links[i].className = ''; }
    }
  }
  function onRoute() {
    stopPoll();
    var r = route();
    setActive(r);
    if (r === '/patient') { viewPatient(); }
    else if (r === '/reception') { viewReception(); }
    else if (r === '/admin') { viewAdmin(); }
    else { viewHome(); }
    try { window.scrollTo(0, 0); } catch (e) { }
  }

  /* ---------------- أيقونات ---------------- */
  var ICON = {
    receipt: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>',
    search: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    chart: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'
  };

  /* ---------------- الرئيسية ---------------- */
  function viewHome() {
    var v = $('#view');
    var html = '' +
      '<section class="hero">' +
      '<span class="pill">' + esc(CFG.version) + '</span>' +
      '<h1>نتائج التحاليل أونلاين</h1>' +
      '<p>' + esc(CFG.labName) + ' — 6 فروع في محافظة الدقهلية. المريض يعرف نتيجته بالموبايل والكود، والمعمل يرفع النتيجة في دقيقة.</p>' +
      '</section>' +
      '<div class="tiles">' +
      '<a class="tile" href="#/reception"><span class="t-ico">' + ICON.receipt + '</span><b>لوحة الاستقبال</b><span>إدخال الكود والموبايل واسم المريض، ورفع ملفات النتيجة، ورسالة واتساب جاهزة.</span></a>' +
      '<a class="tile" href="#/patient"><span class="t-ico">' + ICON.search + '</span><b>صفحة المريض</b><span>يدخل رقمه والكود ويشوف كل ملفات نتيجته: عرض، تحميل، طباعة.</span></a>' +
      '<a class="tile" href="#/admin"><span class="t-ico">' + ICON.chart + '</span><b>لوحة الإدارة</b><span>كل الأكواد وحالتها وعدد الملفات، بحث، وتصدير.</span></a>' +
      '</div>' +
      '<section class="card" style="margin-top:16px">' +
      '<h2>إزاي بيشتغل؟</h2>' +
      '<p class="card-sub">3 خطوات بس، وكل حاجة على جهاز المعمل — مفيش سيرفر ولا اشتراك.</p>' +
      '<div class="row">' +
      '<div class="field"><b>1. الاستقبال</b><p>يكتب الكود والموبايل والاسم → النتيجة تبقى «جاري التنفيذ».</p></div>' +
      '<div class="field"><b>2. رفع الملفات</b><p>لما النتيجة تخلص، يرفع ملف PDF أو أكثر لنفس الكود → الحالة تبقى «جاهزة».</p></div>' +
      '<div class="field"><b>3. واتساب</b><p>زر واحد يجهّز رسالة فيها الكود ولينك الموقع ولينك تطبيق المرضى.</p></div>' +
      '</div>' +
      '</section>' +
      '<section class="card">' +
      '<h2>أكواد تجربة</h2>' +
      '<p class="card-sub">بيانات وهمية للتجربة بس — مفيش أي بيانات مريض حقيقي في النسخة دي.</p>' +
      '<div class="demo" id="home-demo"><b>جرّب من صفحة المريض:</b><ul><li>جاري التحميل…</li></ul></div>' +
      '</section>';
    v.innerHTML = html;
    Store.all(function (rows) {
      var box = $('#home-demo');
      if (!box) { return; }
      rows.sort(function (a, b) { return a.code < b.code ? -1 : 1; });
      var s = '<b>جرّب من صفحة المريض:</b><ul>';
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        s += '<li>كود <code>' + esc(r.code) + '</code> — موبايل <code>' + esc(r.phone) + '</code> — ' +
          (r.status === 'ready' ? 'جاهزة (' + r.files.length + ' ملف)' : 'جاري التنفيذ') + '</li>';
      }
      s += '</ul>';
      box.innerHTML = s;
    });
  }

  /* ---------------- لوحة الاستقبال ---------------- */
  var rcRec = null;

  function viewReception() {
    var v = $('#view');
    var opts = '';
    for (var i = 0; i < CFG.branches.length; i++) {
      opts += '<option value="' + esc(CFG.branches[i]) + '">' + esc(CFG.branches[i]) + '</option>';
    }
    v.innerHTML = '' +
      '<section class="card">' +
      '<h2>بيانات المريض</h2>' +
      '<p class="card-sub">اكتب الكود اللي هيتكتب على الكارت ورقم الموبايل والاسم. لو الكود موجود قبل كده، بياناته هتظهر.</p>' +
      '<div class="row">' +
      '<div class="field"><label for="rc-code">كود المريض <span class="hint">(أرقام أو حروف)</span></label>' +
      '<input id="rc-code" type="text" autocomplete="off" placeholder="مثال: 1001"></div>' +
      '<div class="field"><label for="rc-phone">رقم الموبايل</label>' +
      '<input id="rc-phone" type="tel" inputmode="tel" autocomplete="off" placeholder="01xxxxxxxxx"></div>' +
      '</div>' +
      '<div class="row">' +
      '<div class="field"><label for="rc-name">اسم المريض</label>' +
      '<input id="rc-name" type="text" autocomplete="off" placeholder="الاسم زي ما هو على النتيجة"></div>' +
      '<div class="field"><label for="rc-branch">الفرع</label><select id="rc-branch">' + opts + '</select></div>' +
      '</div>' +
      '<div class="actions">' +
      '<button type="button" class="btn btn-primary" id="rc-save">حفظ وبدء التنفيذ</button>' +
      '<button type="button" class="btn btn-ghost" id="rc-newcode">توليد كود جديد</button>' +
      '</div>' +
      '<div id="rc-msg"></div>' +
      '</section>' +
      '<section class="card" id="rc-files-card"><h2>ملفات النتيجة</h2><div id="rc-files"></div></section>' +
      '<section class="card" id="rc-wa-card"><h2>رسالة الواتساب</h2>' +
      '<p class="card-sub">الرسالة فيها الكود في سطر لوحده (سهل ينسخه)، ولينك صفحة النتايج، ولينك تطبيق المرضى.</p>' +
      '<textarea id="wa-text" readonly placeholder="هتظهر الرسالة هنا بعد ما تحفظ بيانات المريض"></textarea>' +
      '<div class="actions">' +
      '<button type="button" class="btn btn-green" id="wa-send">ابعت الكود واتساب</button>' +
      '<button type="button" class="btn btn-ghost" id="wa-copy">نسخ الرسالة</button>' +
      '</div><div id="wa-msg"></div></section>';

    $('#rc-save').onclick = rcSave;
    $('#rc-newcode').onclick = rcNewCode;
    $('#rc-code').onchange = rcLookup;
    $('#rc-code').onblur = rcLookup;
    $('#wa-send').onclick = waSend;
    $('#wa-copy').onclick = waCopy;
    rcRec = null;
    rcRenderFiles();
    if (window.__rcPrefill) {
      $('#rc-code').value = window.__rcPrefill.code || '';
      window.__rcPrefill = null;
      rcLookup();
    }
  }

  function rcMsg(text, kind) {
    var box = $('#rc-msg');
    if (!box) { return; }
    box.innerHTML = text ? '<div class="note note-' + kind + '">' + esc(text) + '</div>' : '';
  }

  function rcNewCode() {
    Store.all(function (rows) {
      var used = {}, i;
      for (i = 0; i < rows.length; i++) { used[rows[i].code] = 1; }
      var n = 1001;
      while (used[String(n)]) { n++; }
      $('#rc-code').value = String(n);
      rcLookup();
    });
  }

  function rcLookup() {
    var code = normCode($('#rc-code').value);
    if (!code) { rcRec = null; rcRenderFiles(); return; }
    Store.get(code, function (rec) {
      if (rec) {
        rcRec = rec;
        $('#rc-phone').value = rec.phone || '';
        $('#rc-name').value = rec.name || '';
        if (rec.branch) { $('#rc-branch').value = rec.branch; }
        rcMsg('الكود ده موجود بالفعل — بياناته ظاهرة تحت، وأي تعديل هيتحفظ على نفس الكود.', 'info');
      } else {
        rcRec = null;
        rcMsg('', 'info');
      }
      rcRenderFiles();
    });
  }

  function rcSave() {
    var code = normCode($('#rc-code').value);
    var phone = normPhone($('#rc-phone').value);
    var name = String($('#rc-name').value || '').trim();
    var branch = $('#rc-branch').value;
    if (!code) { rcMsg('اكتب كود المريض الأول.', 'err'); return; }
    if (!validPhone(phone)) { rcMsg('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 01.', 'err'); return; }
    if (!name) { rcMsg('اكتب اسم المريض.', 'err'); return; }
    Store.get(code, function (existing) {
      var rec = existing || { code: code, createdAt: nowMs(), files: [], status: 'pending' };
      rec.phone = phone; rec.name = name; rec.branch = branch;
      rec.updatedAt = nowMs();
      if (!rec.files || !rec.files.length) { rec.status = 'pending'; } else { rec.status = 'ready'; }
      Store.put(rec, function () {
        rcRec = rec;
        rcMsg(existing ? 'تم تحديث بيانات الكود ' + code + '.' : 'تم حفظ الكود ' + code + ' — الحالة: جاري التنفيذ.', 'ok');
        rcRenderFiles();
      });
    });
  }

  function statusChip(rec) {
    return rec.status === 'ready'
      ? '<span class="chip chip-ready">جاهزة</span>'
      : '<span class="chip chip-pending">جاري التنفيذ</span>';
  }

  function rcRenderFiles() {
    var box = $('#rc-files');
    if (!box) { return; }
    if (!rcRec) {
      box.innerHTML = '<div class="note note-info">اكتب كود المريض واحفظ بياناته الأول، وبعد كده ارفع ملفات النتيجة.</div>';
      var wa0 = $('#wa-text'); if (wa0) { wa0.value = ''; }
      return;
    }
    var rec = rcRec;
    var s = '' +
      '<div class="note note-ok" style="display:flex;flex-wrap:wrap;align-items:center">' +
      '<b style="margin-left:10px">كود ' + esc(rec.code) + '</b>' + statusChip(rec) +
      '<span style="margin-right:auto;font-size:13.5px;color:#5b6f82">' + esc(rec.name) + ' — ' + esc(rec.phone) + '</span>' +
      '</div>' +
      '<div class="field" style="margin-top:10px">' +
      '<label>أضف ملفات النتيجة <span class="hint">(PDF — ممكن أكتر من ملف لنفس الكود)</span></label>' +
      '<input type="file" id="rc-upload" class="sr-only" accept="application/pdf,image/*" multiple>' +
      '<label class="btn btn-primary uploadbtn" for="rc-upload">+ اختر ملفات النتيجة</label>' +
      '</div>';
    if (rec.files && rec.files.length) {
      s += '<ul class="files">';
      for (var i = 0; i < rec.files.length; i++) {
        var f = rec.files[i];
        s += '<li><span class="fbadge">PDF</span><span class="fi"><b dir="auto">' + esc(f.name) + '</b>' +
          '<span>' + fmtSize(f.size) + ' — اتضاف ' + fmtTime(f.addedAt) + '</span></span>' +
          '<span class="fa"><button type="button" class="btn btn-ghost btn-sm" data-view="' + i + '">عرض</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-del="' + i + '">حذف</button></span></li>';
      }
      s += '</ul>';
      s += '<p class="card-sub" style="margin-top:6px">آخر تحديث: ' + fmtDateTime(rec.updatedAt) + '</p>';
    } else {
      s += '<div class="note note-warn">مفيش ملفات لسه — النتيجة «جاري التنفيذ» لحد ما ترفع أول ملف.</div>';
    }
    box.innerHTML = s;

    var up = $('#rc-upload');
    if (up) { up.onchange = rcUpload; }
    var vs = box.querySelectorAll('[data-view]'), i2;
    for (i2 = 0; i2 < vs.length; i2++) {
      vs[i2].onclick = function () {
        var idx = parseInt(this.getAttribute('data-view'), 10);
        openViewer(rcRec.files[idx]);
      };
    }
    var ds = box.querySelectorAll('[data-del]'), i3;
    for (i3 = 0; i3 < ds.length; i3++) {
      ds[i3].onclick = function () {
        var idx = parseInt(this.getAttribute('data-del'), 10);
        if (!window.confirm('تحذف الملف ده من الكود ' + rcRec.code + '؟')) { return; }
        rcRec.files.splice(idx, 1);
        rcRec.status = rcRec.files.length ? 'ready' : 'pending';
        rcRec.updatedAt = nowMs();
        Store.put(rcRec, function () { rcRenderFiles(); });
      };
    }
    rcRenderWa();
  }

  function rcUpload(e) {
    var input = e.target, files = input.files, i;
    if (!files || !files.length) { return; }
    var rec = rcRec;
    for (i = 0; i < files.length; i++) {
      rec.files.push({
        id: 'f' + nowMs() + '-' + i, name: files[i].name,
        size: files[i].size, addedAt: nowMs(), blob: files[i]
      });
    }
    rec.status = 'ready';
    rec.updatedAt = nowMs();
    Store.put(rec, function () {
      input.value = '';
      rcMsg('تم رفع ' + files.length + ' ملف — الحالة بقت «جاهزة».', 'ok');
      rcRenderFiles();
    });
  }

  function waMessage(rec) {
    return '' + CFG.labName + '\n' +
      'أهلاً وسهلاً بك\n\n' +
      'كود النتيجة\n' + rec.code + '\n\n' +
      'اعرف نتيجتك من الموقع:\n' + CFG.resultsUrl + '\n\n' +
      'تطبيق المرضى على الموبايل:\n' + CFG.appUrl + '\n\n' +
      'موقع المعمل:\n' + CFG.siteUrl + '\n\n' +
      'لو محتاج مساعدة: ' + CFG.phone;
  }

  function rcRenderWa() {
    var ta = $('#wa-text');
    if (!ta) { return; }
    ta.value = rcRec ? waMessage(rcRec) : '';
  }

  function waSend() {
    if (!rcRec) { waNote('احفظ بيانات المريض الأول.', 'err'); return; }
    rcRenderWa();
    var url = 'https://wa.me/' + intlPhone(rcRec.phone) + '?text=' + encodeURIComponent(waMessage(rcRec));
    window.open(url, '_blank');
    waNote('تم تجهيز الرسالة وفتح واتساب على رقم ' + normPhone(rcRec.phone) + '.', 'ok');
  }

  function waCopy() {
    if (!rcRec) { waNote('احفظ بيانات المريض الأول.', 'err'); return; }
    var ta = $('#wa-text');
    rcRenderWa();
    ta.focus(); ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    if (ok) { waNote('تم نسخ الرسالة.', 'ok'); }
    else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(ta.value);
      waNote('تم نسخ الرسالة.', 'ok');
    } else { waNote('الرسالة محددة — اضغط Ctrl+C أو نسخ من الموبايل.', 'info'); }
  }
  function waNote(t, k) {
    var b = $('#wa-msg');
    if (b) { b.innerHTML = '<div class="note note-' + k + '">' + esc(t) + '</div>'; }
  }

  /* ---------------- صفحة المريض ---------------- */
  function viewPatient() {
    var v = $('#view');
    v.innerHTML = '' +
      '<section class="card">' +
      '<h2>اعرف نتيجتك</h2>' +
      '<p class="card-sub">اكتب رقم الموبايل اللي في الاستقبال والكود اللي على الكارت أو في رسالة الواتساب.</p>' +
      '<div class="row">' +
      '<div class="field"><label for="pt-phone">رقم الموبايل</label>' +
      '<input id="pt-phone" type="tel" inputmode="tel" autocomplete="off" placeholder="01xxxxxxxxx"></div>' +
      '<div class="field"><label for="pt-code">كود النتيجة</label>' +
      '<input id="pt-code" type="text" autocomplete="off" placeholder="مثال: 1001"></div>' +
      '</div>' +
      '<div class="actions"><button type="button" class="btn btn-primary btn-block" id="pt-go">اعرض نتيجتي</button></div>' +
      '<div id="pt-out" aria-live="polite"></div>' +
      '</section>' +
      '<section class="card"><h3 style="margin-bottom:6px">محتاج مساعدة؟</h3>' +
      '<p class="card-sub" style="margin-bottom:8px">كلم المعمل على ' + esc(CFG.phone) + ' — من 8 صباحًا لـ 10 مساءً، السبت للخميس.</p>' +
      '<div class="demo"><b>للتجربة في النسخة دي:</b><ul>' +
      '<li>كود <code>1001</code> — موبايل <code>01000000001</code> — نتيجة جاهزة فيها 5 ملفات</li>' +
      '<li>كود <code>1002</code> — موبايل <code>01000000002</code> — لسه جاري التنفيذ</li>' +
      '<li>أي كود تاني — رسالة «مفيش نتيجة مطابقة»</li>' +
      '</ul></div>' +
      '</section>';
    $('#pt-go').onclick = ptGo;
    $('#pt-code').onkeydown = function (e) { if (e.keyCode === 13) { ptGo(); } };
    $('#pt-phone').onkeydown = function (e) { if (e.keyCode === 13) { ptGo(); } };
    var pre = window.__ptPrefill;
    if (pre) {
      window.__ptPrefill = null;
      $('#pt-phone').value = pre.phone || '';
      $('#pt-code').value = pre.code || '';
      ptGo();
    }
  }

  function ptGo() {
    var phone = normPhone($('#pt-phone').value);
    var code = normCode($('#pt-code').value);
    var out = $('#pt-out');
    if (!phone || !code) {
      out.innerHTML = '<div class="note note-err">اكتب رقم الموبايل والكود.</div>';
      return;
    }
    Store.get(code, function (rec) {
      if (!rec || normPhone(rec.phone) !== phone) {
        out.innerHTML = '<div class="note note-err">مفيش نتيجة مطابقة للبيانات دي. اتأكد من رقم الموبايل والكود — هتلاقيهم على كارت النتيجة أو في رسالة الواتساب.</div>';
        return;
      }
      if (rec.status !== 'ready' || !rec.files || !rec.files.length) {
        out.innerHTML = '' +
          '<div class="waiting">' +
          '<div class="dots"><span class="blink">●</span><span class="blink" style="animation-delay:.3s">●</span><span class="blink" style="animation-delay:.6s">●</span></div>' +
          '<b>نتيجتك لسه جاري تنفيذها</b>' +
          '<p>النتيجة بتظهر هنا أول ما تكون جاهزة. الصفحة بتحدّث لوحدها، أو دوس «تحديث» بعد شوية.</p>' +
          '<div class="actions" style="margin-top:12px"><button type="button" class="btn btn-ghost" id="pt-refresh">تحديث</button></div>' +
          '<p style="margin-top:10px;font-size:13px;color:#8b9aa9">كود: ' + esc(rec.code) + ' — بدأت ' + fmtDateTime(rec.createdAt) + '</p>' +
          '</div>';
        $('#pt-refresh').onclick = ptGo;
        stopPoll();
        POLL = setInterval(function () {
          if (route() !== '/patient') { stopPoll(); return; }
          Store.get(code, function (r2) {
            if (r2 && r2.status === 'ready' && r2.files && r2.files.length) { stopPoll(); ptGo(); }
          });
        }, 10000);
        return;
      }
      stopPoll();
      out.innerHTML = ptResult(rec);
      ptWire(rec);
    });
  }

  function ptResult(rec) {
    var s = '' +
      '<div class="note note-ok" style="display:flex;flex-wrap:wrap;align-items:center">' +
      '<b style="margin-left:10px">أهلاً ' + esc(rec.name) + '</b>' + statusChip(rec) +
      '<span style="margin-right:auto;font-size:13px;color:#3f6b52">' + rec.files.length + ' ملف — كود ' + esc(rec.code) + '</span>' +
      '</div>' +
      '<p class="card-sub">النتيجة اتعملت ' + fmtDateTime(rec.updatedAt) + ' — تقدر تعرضها أو تحمّلها أو تطبعها من موبايلك.</p>' +
      '<ul class="files">';
    for (var i = 0; i < rec.files.length; i++) {
      var f = rec.files[i];
      s += '<li><span class="fbadge">PDF</span><span class="fi"><b dir="auto">' + esc(f.name) + '</b>' +
        '<span>' + fmtSize(f.size) + '</span></span>' +
        '<span class="fa">' +
        '<button type="button" class="btn btn-primary btn-sm" data-ptview="' + i + '">عرض</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-ptdl="' + i + '">تحميل</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-ptprint="' + i + '">طباعة</button>' +
        '</span></li>';
    }
    s += '</ul>';
    return s;
  }

  function ptWire(rec) {
    var out = $('#pt-out'), i;
    var vs = out.querySelectorAll('[data-ptview]');
    for (i = 0; i < vs.length; i++) {
      vs[i].onclick = function () { openViewer(rec.files[parseInt(this.getAttribute('data-ptview'), 10)]); };
    }
    var ds = out.querySelectorAll('[data-ptdl]');
    for (i = 0; i < ds.length; i++) {
      ds[i].onclick = function () {
        var f = rec.files[parseInt(this.getAttribute('data-ptdl'), 10)];
        download(f.blob, f.name);
      };
    }
    var ps = out.querySelectorAll('[data-ptprint]');
    for (i = 0; i < ps.length; i++) {
      ps[i].onclick = function () { printFile(rec.files[parseInt(this.getAttribute('data-ptprint'), 10)]); };
    }
  }

  /* ---------------- عارض الملفات ---------------- */
  var viewerUrl = null;

  function openViewer(file) {
    if (!file || !file.blob) { return; }
    if (viewerUrl) { try { URL.revokeObjectURL(viewerUrl); } catch (e) { } }
    viewerUrl = URL.createObjectURL(file.blob);
    $('#modal-title').textContent = file.name || 'النتيجة';
    $('#modal-frame').src = viewerUrl;
    $('#modal-dl').href = viewerUrl;
    $('#modal-dl').setAttribute('download', file.name || 'result.pdf');
    $('#modal-open').href = viewerUrl;
    $('#modal').hidden = false;
    $('#modal').setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeViewer() {
    var m = $('#modal');
    if (!m || m.hidden) { return; }
    m.hidden = true;
    m.setAttribute('aria-hidden', 'true');
    $('#modal-frame').src = 'about:blank';
    document.body.style.overflow = '';
    if (viewerUrl) { try { URL.revokeObjectURL(viewerUrl); } catch (e) { } viewerUrl = null; }
  }

  function printFile(file) {
    if (!file || !file.blob) { return; }
    var url = URL.createObjectURL(file.blob);
    var f = document.createElement('iframe');
    f.style.position = 'fixed'; f.style.left = '-9999px'; f.style.top = '0';
    f.style.width = '1px'; f.style.height = '1px'; f.style.border = '0';
    f.src = url;
    f.onload = function () {
      setTimeout(function () {
        try { f.contentWindow.focus(); f.contentWindow.print(); }
        catch (e) { window.open(url, '_blank'); }
      }, 250);
    };
    document.body.appendChild(f);
    setTimeout(function () { if (f.parentNode) { f.parentNode.removeChild(f); } }, 90000);
  }

  /* ---------------- لوحة الإدارة ---------------- */
  var admRows = [], admQuery = '', admFilter = 'all';

  function viewAdmin() {
    var v = $('#view');
    v.innerHTML = '' +
      '<section class="card">' +
      '<h2>لوحة الإدارة</h2>' +
      '<p class="card-sub">كل الأكواد على الجهاز ده، وحالة كل نتيجة وعدد ملفاتها.</p>' +
      '<div class="stats" id="adm-stats"></div>' +
      '<div class="row" style="margin-top:6px">' +
      '<div class="field" style="flex:2 1 260px"><label for="adm-q">بحث</label>' +
      '<input id="adm-q" type="search" autocomplete="off" placeholder="كود، اسم، أو موبايل"></div>' +
      '<div class="field" style="flex:1 1 170px"><label for="adm-filter">الحالة</label>' +
      '<select id="adm-filter"><option value="all">الكل</option><option value="ready">جاهزة</option><option value="pending">جاري التنفيذ</option></select></div>' +
      '</div>' +
      '<div class="actions">' +
      '<button type="button" class="btn btn-primary btn-sm" id="adm-csv">تصدير CSV</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="adm-json">نسخة احتياطية JSON</button>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="adm-print">طباعة القائمة</button>' +
      '</div>' +
      '<div class="tablewrap"><table class="tbl" id="adm-table"></table></div>' +
      '<div class="adm-cards" id="adm-cards"></div>' +
      '</section>' +
      '<section class="card">' +
      '<h3>منطقة الخطر</h3>' +
      '<p class="card-sub">البيانات كلها على الجهاز ده — مفيش نسخة على أي سيرفر.</p>' +
      '<div class="actions">' +
      '<button type="button" class="btn btn-ghost btn-sm" id="adm-reseed">إعادة بيانات التجربة</button>' +
      '<button type="button" class="btn btn-danger btn-sm" id="adm-clear">حذف كل البيانات</button>' +
      '</div><div id="adm-msg"></div>' +
      '</section>';

    $('#adm-q').oninput = function () { admQuery = this.value; admPaint(); };
    $('#adm-filter').onchange = function () { admFilter = this.value; admPaint(); };
    $('#adm-csv').onclick = admExportCsv;
    $('#adm-json').onclick = admExportJson;
    $('#adm-print').onclick = function () { window.print(); };
    $('#adm-reseed').onclick = function () {
      if (!window.confirm('هتمسح البيانات الحالية وتتحط بيانات التجربة من جديد. تكمل؟')) { return; }
      Store.clear(function () { seedDemo(function () { admLoad(); admNote('تم تحميل بيانات التجربة.', 'ok'); }); });
    };
    $('#adm-clear').onclick = function () {
      if (!window.confirm('حذف كل الأكواد والملفات من الجهاز؟ الخطوة دي مش هترجع.')) { return; }
      Store.clear(function () { admLoad(); admNote('تم حذف كل البيانات.', 'ok'); });
    };
    admLoad();
  }

  function admNote(t, k) {
    var b = $('#adm-msg');
    if (b) { b.innerHTML = t ? '<div class="note note-' + k + '">' + esc(t) + '</div>' : ''; }
  }

  function admLoad() {
    Store.all(function (rows) {
      admRows = rows || [];
      admRows.sort(function (a, b) { return b.updatedAt - a.updatedAt; });
      admPaint();
    });
  }

  function admPaint() {
    var rows = admRows, q = admQuery.trim().toLowerCase(), i;
    var totalFiles = 0, ready = 0, pending = 0;
    for (i = 0; i < rows.length; i++) {
      totalFiles += (rows[i].files ? rows[i].files.length : 0);
      if (rows[i].status === 'ready') { ready++; } else { pending++; }
    }
    var st = $('#adm-stats');
    if (st) {
      st.innerHTML = '' +
        '<div class="stat"><b>' + rows.length + '</b><span>إجمالي الأكواد</span></div>' +
        '<div class="stat"><b>' + ready + '</b><span>نتائج جاهزة</span></div>' +
        '<div class="stat"><b>' + pending + '</b><span>جاري التنفيذ</span></div>' +
        '<div class="stat"><b>' + totalFiles + '</b><span>إجمالي الملفات</span></div>';
    }
    var shown = [], r;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (admFilter !== 'all' && r.status !== admFilter) { continue; }
      if (q) {
        var hay = (r.code + ' ' + r.name + ' ' + r.phone + ' ' + (r.branch || '')).toLowerCase();
        if (hay.indexOf(q) === -1) { continue; }
      }
      shown.push(r);
    }
    var t = $('#adm-table');
    if (!t) { return; }
    var s = '<thead><tr><th>الكود</th><th>الاسم</th><th>الموبايل</th><th class="hide-sm">الفرع</th>' +
      '<th>الملفات</th><th>الحالة</th><th class="hide-sm">آخر تحديث</th><th>إجراءات</th></tr></thead><tbody>';
    var cards = '';
    if (!shown.length) {
      s += '<tr><td colspan="8" style="text-align:center;color:#7b8b9c;padding:22px">مفيش نتائج مطابقة.</td></tr>';
    }
    for (i = 0; i < shown.length; i++) {
      r = shown[i];
      s += '<tr>' +
        '<td class="code">' + esc(r.code) + '</td>' +
        '<td>' + esc(r.name) + '</td>' +
        '<td dir="ltr" style="text-align:right">' + esc(r.phone) + '</td>' +
        '<td class="hide-sm">' + esc(r.branch || '—') + '</td>' +
        '<td>' + (r.files ? r.files.length : 0) + '</td>' +
        '<td>' + statusChip(r) + '</td>' +
        '<td class="hide-sm">' + fmtDateTime(r.updatedAt) + '</td>' +
        '<td class="nowrap"><button type="button" class="btn btn-ghost btn-sm" data-adm-open="' + esc(r.code) + '">عرض</button> ' +
        '<button type="button" class="btn btn-danger btn-sm" data-adm-del="' + esc(r.code) + '">حذف</button></td>' +
        '</tr>';
      cards += '<div class="adm-card">' +
        '<div class="adm-top"><b class="code">' + esc(r.code) + '</b>' + statusChip(r) +
        '<span class="adm-count">' + (r.files ? r.files.length : 0) + ' ملف</span></div>' +
        '<div class="adm-name" dir="auto">' + esc(r.name) + '</div>' +
        '<div class="adm-meta"><span dir="ltr">' + esc(r.phone) + '</span> · ' + esc(r.branch || '—') + '</div>' +
        '<div class="adm-meta">' + fmtDateTime(r.updatedAt) + '</div>' +
        '<div class="adm-actions"><button type="button" class="btn btn-ghost btn-sm" data-adm-open="' + esc(r.code) + '">عرض</button>' +
        '<button type="button" class="btn btn-danger btn-sm" data-adm-del="' + esc(r.code) + '">حذف</button></div>' +
        '</div>';
    }
    s += '</tbody>';
    t.innerHTML = s;
    var cbox = $('#adm-cards');
    if (cbox) { cbox.innerHTML = cards || '<div class="note note-info">مفيش نتائج مطابقة.</div>'; }

    var os = document.querySelectorAll('#adm-table [data-adm-open], #adm-cards [data-adm-open]');
    var ds = document.querySelectorAll('#adm-table [data-adm-del], #adm-cards [data-adm-del]');
    for (i = 0; i < os.length; i++) {
      os[i].onclick = function () {
        var code = this.getAttribute('data-adm-open');
        Store.get(code, function (rec) {
          if (!rec) { return; }
          if (rec.files && rec.files.length) { openViewer(rec.files[0]); }
          else {
            window.__rcPrefill = { code: code };
            location.hash = '#/reception';
          }
        });
      };
    }
    for (i = 0; i < ds.length; i++) {
      ds[i].onclick = function () {
        var code = this.getAttribute('data-adm-del');
        if (!window.confirm('تحذف الكود ' + code + ' وكل ملفاته؟')) { return; }
        Store.del(code, function () { admLoad(); });
      };
    }
  }

  function admExportCsv() {
    var rows = admRows.slice(0), i;
    rows.sort(function (a, b) { return a.code < b.code ? -1 : 1; });
    var lines = ['\uFEFF' + 'الكود,الاسم,الموبايل,الفرع,عدد الملفات,الحالة,تاريخ الإنشاء,آخر تحديث'];
    for (i = 0; i < rows.length; i++) {
      var r = rows[i];
      lines.push([
        csv(r.code), csv(r.name), csv(r.phone), csv(r.branch || ''),
        (r.files ? r.files.length : 0),
        (r.status === 'ready' ? 'جاهزة' : 'جاري التنفيذ'),
        csv(fmtDateTime(r.createdAt)), csv(fmtDateTime(r.updatedAt))
      ].join(','));
    }
    download(new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'alnour-results-' + stamp() + '.csv');
    admNote('تم تصدير ' + rows.length + ' كود في ملف CSV.', 'ok');
  }
  function csv(v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());
  }
  function admExportJson() {
    var rows = admRows.slice(0), i, out = [];
    for (i = 0; i < rows.length; i++) {
      var r = rows[i], files = [];
      for (var k = 0; k < (r.files || []).length; k++) {
        files.push({ name: r.files[k].name, size: r.files[k].size, addedAt: r.files[k].addedAt });
      }
      out.push({ code: r.code, name: r.name, phone: r.phone, branch: r.branch, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt, files: files });
    }
    download(new Blob([JSON.stringify({ lab: CFG.labName, exportedAt: nowMs(), cases: out }, null, 2)], { type: 'application/json' }), 'alnour-results-' + stamp() + '.json');
    admNote('تم تصدير نسخة JSON (بيانات الأكواد بدون ملفات PDF).', 'ok');
  }

  /* ---------------- التشغيل ---------------- */
  function boot() {
    Store.open(function () {
      seedIfEmpty(function () {
        onRoute();
        if (!Store.usingIdb()) {
          var w = document.createElement('div');
          w.className = 'note note-warn';
          w.style.margin = '10px auto 0';
          w.style.maxWidth = '1000px';
          w.textContent = 'تنبيه: المتصفح ده مش بيسمح بالتخزين الدائم — البيانات هتفضل في الذاكرة لحد ما تقفل الصفحة.';
          var main = $('#view');
          if (main && main.parentNode) { main.parentNode.insertBefore(w, main); }
        }
      });
    });
    window.addEventListener('hashchange', onRoute, false);
    var mc = $('#modal-close');
    if (mc) { mc.onclick = closeViewer; }
    var mp = $('#modal-print');
    if (mp) {
      mp.onclick = function () {
        var fr = $('#modal-frame');
        try { fr.contentWindow.focus(); fr.contentWindow.print(); }
        catch (e) { if (viewerUrl) { window.open(viewerUrl, '_blank'); } }
      };
    }
    var mo = $('#modal');
    if (mo) {
      mo.onclick = function (e) { if (e.target === mo) { closeViewer(); } };
    }
    document.addEventListener('keydown', function (e) {
      if (e.keyCode === 27) { closeViewer(); }
    }, false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, false);
  } else { boot(); }

  /* واجهة بسيطة للاختبار الآلي */
  window.__alnour = {
    cfg: CFG,
    store: Store,
    seed: function (cb) { Store.clear(function () { seedDemo(function () { if (cb) { cb(); } }); }); },
    routes: function () { return route(); }
  };
})();
