function len(x) { return typeof x === 'object' && x !== null && !Array.isArray(x) ? Object.keys(x).length : x.length; }
function range(a, b) { if (b === undefined) { b = a; a = 0; } var r = []; for (var i = a; i < b; i++) r.push(i); return r; }
function str(x) { return String(x); }
function num(x) { return Number(x); }
function keys(o) { return Object.keys(o); }
function to_json(x) { return JSON.stringify(x, null, 2); }
async function __send(url, options) {
  var res = await fetch(url, options);
  var text = await res.text();
  var data = text;
  try { data = JSON.parse(text); } catch (e) {}
  return { status: res.status, ok: res.ok, data: data };
}
async function get(url, headers) { return __send(url, { headers: headers || {} }); }
async function post(url, body, headers) {
  var h = Object.assign({ 'Content-Type': 'application/json' }, headers || {});
  return __send(url, { method: 'POST', headers: h, body: typeof body === 'string' ? body : JSON.stringify(body) });
}
async function __main() {
  var name = `World`;
  function greet(person) {
    console.log((`Hello, ` + person));
  }
  greet(name);
  for (var i = 1; i <= 3; i++) {
    console.log(i);
  }
  function fact(n) {
    if ((n <= 1)) {
      return 1;
    } else {
      return (n * fact((n - 1)));
    }
  }
  console.log(`5! =`, fact(5));
  var count = 0;
  while ((count < 3)) {
    count += 1;
  }
  console.log(`count is`, count);
  if (((name === `World`) && (count === 3))) {
    console.log(`It works!`);
  } else if ((name === `x`)) {
    console.log(`no`);
  } else {
    console.log(`nope`);
  }
}
var __nile = __main().catch(function (e) {
  var why = e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '';
  console.error('Nile error: ' + (e && e.message ? e.message : e) + why);
  process.exitCode = 1;
});
