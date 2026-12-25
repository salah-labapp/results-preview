/* اختبار آلي لنظام نتائج معامل النور — Chromium + Firefox، موبايل 390 وديسكتوب 1280 */
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');
var pw = require('playwright');

var ROOT = path.resolve(__dirname, '..');
var PORT = 8099;
var BASE = 'http://127.0.0.1:' + PORT + '/';
var ARGS = process.argv.slice(2);
function arg(name, def) {
  for (var i = 0; i < ARGS.length; i++) {
    if (ARGS[i].indexOf('--' + name + '=') === 0) { return ARGS[i].split('=')[1]; }
  }
  return def;
}
var RUNS = parseInt(arg('runs', '3'), 10);
var ENGINE = arg('engine', 'all');
var SHOTS = arg('shots', '0') === '1';
var OUT = path.join(ROOT, 'tests', 'results.json');

var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.pdf': 'application/pdf', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };

function serve(cb) {
  var s = http.createServer(function (req, res) {
    var u = decodeURIComponent(req.url.split('?')[0]);
    if (u === '/') { u = '/index.html'; }
    var f = path.join(ROOT, u);
    if (f.indexOf(ROOT) !== 0 || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  s.listen(PORT, '127.0.0.1', function () { cb(s); });
}

var results = [];
function rec(engine, vp, run, name, ok, detail) {
  results.push({ engine: engine, viewport: vp, run: run, test: name, ok: !!ok, detail: detail || '' });
  console.log((ok ? 'PASS' : 'FAIL') + ' | ' + engine + ' | ' + vp + ' | run ' + run + ' | ' + name + (ok ? '' : ' >> ' + detail));
}

async function suite(page, engine, vp, run) {
  var errors = [], external = [];
  page.on('pageerror', function (e) { errors.push('pageerror: ' + e.message); });
  page.on('console', function (m) { if (m.type() === 'error') { errors.push('console: ' + m.text()); } });
  page.on('request', function (r) {
    var u = r.url();
    if (u.indexOf(BASE) !== 0 && u.indexOf('blob:') !== 0 && u.indexOf('data:') !== 0 && u.indexOf('about:') !== 0 && u.indexOf('chrome-extension:') !== 0 && u.indexOf('moz-extension:') !== 0 && u.indexOf('chrome://') !== 0) { external.push(u); }
  });
  function chk(name, ok, detail) { rec(engine, vp, run, name, ok, detail); }

  /* 1) الرئيسية */
  await page.goto(BASE + '#/', { waitUntil: 'load' });
  await page.waitForSelector('.tiles .tile', { timeout: 8000 });
  var tiles = await page.locator('.tiles .tile').count();
  chk('home: 3 واجهات ظاهرة', tiles === 3, 'tiles=' + tiles);
  var dir = await page.evaluate(function () { return getComputedStyle(document.body).direction; });
  chk('home: اتجاه الصفحة من اليمين لليسار', dir === 'rtl', 'direction=' + dir);

  /* 2) كود موجود — 5 ملفات */
  await page.goto(BASE + '#/patient', { waitUntil: 'load' });
  await page.waitForSelector('#pt-phone');
  await page.fill('#pt-phone', '01000000001');
  await page.fill('#pt-code', '1001');
  await page.click('#pt-go');
  await page.waitForSelector('[data-ptview]', { timeout: 6000 });
  var nf = await page.locator('[data-ptview]').count();
  chk('patient: كود موجود يعرض 5 ملفات', nf === 5, 'files=' + nf);
  var btns = await page.locator('[data-ptdl]').count();
  chk('patient: تحميل وطباعة لكل ملف', btns === 5, 'dl=' + btns);
  await page.locator('[data-ptview]').first().click();
  await page.waitForSelector('#modal:not([hidden])', { timeout: 4000 });
  var src = await page.getAttribute('#modal-frame', 'src');
  chk('patient: عارض الملف يفتح PDF', !!src && src.indexOf('blob:') === 0, 'src=' + String(src).slice(0, 30));
  await page.click('#modal-close');

  /* 3) كود غير موجود + محاولات متكررة بدون حد */
  var lastMsg = '';
  for (var i = 0; i < 6; i++) {
    await page.fill('#pt-code', '9999');
    await page.fill('#pt-phone', '01000000009');
    await page.click('#pt-go');
    await page.waitForSelector('#pt-out .note-err', { timeout: 4000 });
    lastMsg = await page.locator('#pt-out .note-err').innerText();
  }
  chk('patient: كود غير موجود برسالة واضحة', lastMsg.indexOf('مفيش نتيجة مطابقة') === 0 || lastMsg.indexOf('مفيش نتيجة') > -1, lastMsg);
  var stillWorks = await page.locator('#pt-go').isEnabled();
  chk('patient: 6 محاولات خاطئة ومفيش أي قفل', stillWorks, 'زر البحث لسه شغال');

  /* 4) كود جاري التنفيذ ثم يبقى جاهز */
  await page.fill('#pt-phone', '01000000002');
  await page.fill('#pt-code', '1002');
  await page.click('#pt-go');
  await page.waitForSelector('.waiting', { timeout: 5000 });
  var waitTxt = await page.locator('.waiting').innerText();
  chk('patient: كود جاري التنفيذ يعرض حالة الانتظار', waitTxt.indexOf('جاري تنفيذها') > -1, waitTxt.slice(0, 60));
  await page.evaluate(function () {
    return new Promise(function (res) {
      window.__alnour.store.get('1002', function (r) {
        r.files.push({ id: 't1', name: 'نتيجة تجربة.pdf', size: 1200, addedAt: new Date().getTime(), blob: new Blob(['%PDF-1.4 demo'], { type: 'application/pdf' }) });
        r.status = 'ready'; r.updatedAt = new Date().getTime();
        window.__alnour.store.put(r, function () { res(1); });
      });
    });
  });
  await page.click('#pt-refresh');
  await page.waitForSelector('[data-ptview]', { timeout: 5000 });
  chk('patient: بعد ما النتيجة تجهز بتظهر فورًا', (await page.locator('[data-ptview]').count()) === 1, '');

  /* 5) الاستقبال: كود جديد + رفع ملفين */
  await page.goto(BASE + '#/reception', { waitUntil: 'load' });
  await page.waitForSelector('#rc-code');
  await page.fill('#rc-code', '2001');
  await page.fill('#rc-phone', '01012345678');
  await page.fill('#rc-name', 'مريض اختبار آلي');
  await page.click('#rc-save');
  await page.waitForSelector('#rc-msg .note-ok', { timeout: 5000 });
  var st1 = await page.locator('#rc-files .chip').innerText();
  chk('reception: كود جديد حالته «جاري التنفيذ»', st1.indexOf('جاري التنفيذ') > -1, 'chip=' + st1);
  await page.setInputFiles('#rc-upload', [path.join(ROOT, 'demo-1.pdf'), path.join(ROOT, 'demo-2.pdf')]);
  await page.waitForFunction(function () { return document.querySelectorAll('#rc-files .files li').length === 2; }, null, { timeout: 8000 });
  var st2 = await page.locator('#rc-files .chip').innerText();
  chk('reception: بعد رفع ملفين الحالة «جاهزة»', st2.indexOf('جاهزة') > -1, 'chip=' + st2);
  var waText = await page.inputValue('#wa-text');
  chk('reception: رسالة واتساب فيها الكود', waText.indexOf('2001') > -1, '');
  chk('reception: رسالة واتساب فيها لينك الموقع', waText.indexOf('alnour-site') > -1, '');
  chk('reception: رسالة واتساب فيها لينك تطبيق المرضى', waText.indexOf('alnour-patients') > -1, '');
  await page.evaluate(function () { window.__opened = []; window.open = function (u) { window.__opened.push(u); return null; }; });
  await page.click('#wa-send');
  var opened = await page.evaluate(function () { return window.__opened[0] || ''; });
  chk('reception: زر واتساب يفتح wa.me بالرقم الصحيح', opened.indexOf('https://wa.me/201012345678') === 0, opened.slice(0, 60));

  /* 6) الإدارة */
  await page.goto(BASE + '#/admin', { waitUntil: 'load' });
  await page.waitForSelector('#adm-table tbody tr', { state: 'attached' });
  var rows = await page.locator('#adm-table tbody tr').count();
  chk('admin: كل الأكواد ظاهرة (6 تجربة + 1 جديد)', rows === 7, 'rows=' + rows);
  await page.fill('#adm-q', '2001');
  await page.waitForTimeout(250);
  var rows2 = await page.locator('#adm-table tbody tr').count();
  chk('admin: البحث يفلتر', rows2 === 1, 'rows=' + rows2);
  await page.fill('#adm-q', '');
  await page.waitForTimeout(250);
  await page.evaluate(function () {
    window.__dl = [];
    HTMLAnchorElement.prototype.click = function () { window.__dl.push(this.download || this.href); };
  });
  await page.click('#adm-csv');
  var dls = await page.evaluate(function () { return window.__dl; });
  chk('admin: تصدير CSV', dls.length === 1 && /\.csv$/.test(dls[0]), JSON.stringify(dls));
  await page.click('#adm-json');
  var dls2 = await page.evaluate(function () { return window.__dl; });
  chk('admin: نسخة احتياطية JSON', dls2.length === 2 && /\.json$/.test(dls2[1]), JSON.stringify(dls2));

  /* 7) الوقت 12 ساعة (على صفحة المريض — ظاهرة على الموبايل والديسكتوب) */
  await page.goto(BASE + '#/patient', { waitUntil: 'load' });
  await page.waitForSelector('#pt-phone');
  await page.fill('#pt-phone', '01000000001');
  await page.fill('#pt-code', '1001');
  await page.click('#pt-go');
  await page.waitForSelector('[data-ptview]');
  var body = await page.evaluate(function () { return document.body.innerText; });
  var bad24 = body.match(/(^|[^\d])(1[3-9]|2[0-3]):[0-5]\d([^\d]|$)/);
  chk('time: مفيش أي وقت بصيغة 24 ساعة', !bad24, bad24 ? bad24[0] : '');
  chk('time: الوقت مكتوب صباحًا/ظهرًا/مساءً', /صباحًا|مساءً|ظهرًا/.test(body), body.slice(0, 80));
  chk('ux: مفيش رسالة «حاول بعدين» ولا حد للمحاولات', !/حاول بعد|المحاولات|too many|try later/i.test(body), '');

  /* 8) مفيش موارد خارجية ولا أخطاء */
  chk('perf: مفيش أي طلب لخدمة خارجية', external.length === 0, external.slice(0, 3).join(' , '));
  chk('js: مفيش أخطاء في الكونسول', errors.length === 0, errors.slice(0, 3).join(' | '));

  /* 9) مفيش سكرول أفقي */
  var overflow = await page.evaluate(function () { return document.documentElement.scrollWidth - window.innerWidth; });
  chk('layout: مفيش سكرول أفقي', overflow <= 1, 'overflow=' + overflow + 'px');

  /* 10) صفحة المريض على المقاس ده */
  await page.goto(BASE + '#/patient', { waitUntil: 'load' });
  await page.waitForSelector('#pt-phone');
  var of2 = await page.evaluate(function () { return document.documentElement.scrollWidth - window.innerWidth; });
  chk('layout: صفحة المريض مفيش سكرول أفقي', of2 <= 1, 'overflow=' + of2 + 'px');
}

async function shotsFor(browser, engine) {
  var dir = path.join(ROOT, 'shots');
  if (!fs.existsSync(dir)) { fs.mkdirSync(dir); }
  var sets = [
    { name: 'mobile', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 800 }
  ];
  for (var i = 0; i < sets.length; i++) {
    var s = sets[i];
    var ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: 2, locale: 'ar-EG' });
    var page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(BASE + '#/', { waitUntil: 'load' });
    await page.waitForSelector('.tiles .tile');
    await page.screenshot({ path: path.join(dir, engine + '-' + s.name + '-1-home.png') });
    await page.goto(BASE + '#/patient', { waitUntil: 'load' });
    await page.waitForSelector('#pt-phone');
    await page.fill('#pt-phone', '01000000001');
    await page.fill('#pt-code', '1001');
    await page.click('#pt-go');
    await page.waitForSelector('[data-ptview]');
    await page.screenshot({ path: path.join(dir, engine + '-' + s.name + '-2-result.png') });
    await page.goto(BASE + '#/reception', { waitUntil: 'load' });
    await page.waitForSelector('#rc-code');
    await page.fill('#rc-code', '1001');
    await page.click('#rc-save');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(dir, engine + '-' + s.name + '-3-reception.png') });
    await page.goto(BASE + '#/admin', { waitUntil: 'load' });
    await page.waitForSelector('#adm-table tbody tr', { state: 'attached' });
    await page.screenshot({ path: path.join(dir, engine + '-' + s.name + '-4-admin.png') });
    await ctx.close();
    console.log('shots: ' + engine + ' ' + s.name + ' ok');
  }
}

(async function main() {
  var server = await new Promise(function (res) { serve(res); });
  var engines = ENGINE === 'all' ? ['chromium', 'firefox'] : [ENGINE];
  var all = [];
  for (var e = 0; e < engines.length; e++) {
    var engine = engines[e];
    var browser = engine === 'chromium'
      ? await pw.chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
      : await pw.firefox.launch();
    if (SHOTS) { await shotsFor(browser, engine); }
    else {
      var vps = [
        { name: 'mobile390', width: 390, height: 844 },
        { name: 'desktop1280', width: 1280, height: 800 }
      ];
      for (var v = 0; v < vps.length; v++) {
        for (var r = 1; r <= RUNS; r++) {
          var ctx = await browser.newContext({ viewport: { width: vps[v].width, height: vps[v].height }, locale: 'ar-EG' });
          var page = await ctx.newPage();
          page.setDefaultTimeout(6000);
          try { await suite(page, engine, vps[v].name, r); }
          catch (err) { rec(engine, vps[v].name, r, 'suite crash', false, String(err && err.message || err)); }
          await ctx.close();
        }
      }
    }
    await browser.close();
    all = all.concat(results);
  }
  server.close();
  if (!SHOTS) {
    var prev = [];
    if (fs.existsSync(OUT)) { try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (er) { prev = []; } }
    fs.writeFileSync(OUT, JSON.stringify(prev.concat(results), null, 1), 'utf8');
    var pass = 0, fail = 0;
    for (var i = 0; i < results.length; i++) { if (results[i].ok) { pass++; } else { fail++; } }
    console.log('\n===== ' + pass + ' ناجح / ' + fail + ' فاشل من ' + results.length + ' =====');
    if (fail) { process.exitCode = 1; }
  }
})();
