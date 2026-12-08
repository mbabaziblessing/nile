# Nile: instructions for AI coding assistants

Nile is a small programming language that compiles to JavaScript. It is meant to be simple and readable, like Python, and to run anywhere Node.js 18+ runs. The npm package is `nile-lang`, the command is `nile`, and source files end in `.nile`.

## How the project is laid out
- `src/compiler.js`: the compiler. `compile(source)` returns JavaScript text.
- `src/cli.js`: the command line (`nile run file.nile`, `nile build file.nile`).
- `examples/*.nile`: example programs. Every example must keep working.
- `test/compiler.test.js`: tests using Node's built-in `node:test`.
- `package.json`: no dependencies. Keep it that way.

## How the compiler works today (v0.3)
1. Source lines are joined when a `(`, `[` or `{` is still open, so lists and objects can span lines.
2. Each logical line is handled by its indentation (4 spaces per level, tabs are rejected) and its first words (`fn`, `async fn`, `if`, `elif`, `else`, `while`, `for`, `return`, `break`, `continue`, assignment, or an expression).
3. `expr()` copies one expression into JavaScript. It keeps strings as they are and maps words: `and` to `&&`, `or` to `||`, `not` to `!`, `none` to `null`, `print` to `console.log`, `==` to `===`, `!=` to `!==`.
4. The first assignment to a name becomes `var name = ...`. Scopes are per function, like Python.
5. `PRELUDE` holds built-in functions written in JavaScript: `len`, `range`, `str`, `num`, `keys`, `to_json`, `get`, `post`.
6. The whole program is wrapped in `async function __main()` so top-level `await` works.

The compiler is currently a line-based transpiler, not a full lexer and parser. Replacing it with a real lexer, parser and AST is milestone 0.5 in `docs/ROADMAP.md`, and every bigger feature depends on it.

## Where the language is going
Nile aims to be a full language for many developers. Read `docs/DESIGN.md` (what Nile takes from Python, TypeScript, JavaScript, Rust and Go) and `docs/ROADMAP.md` (the milestones) before changing syntax. Do not invent new syntax that `docs/DESIGN.md` does not describe. If something is missing from the design, stop and ask first.

## Nile syntax at a glance
```
name = "World"
fn greet(person):
    print("Hello, " + person)
async fn load(url):
    r = await get(url)
    return r.data
for i in 1..3:           # includes both ends
    print(i)
for x in range(5):       # 0 to 4
    print(x)
if a and not b:
    print("ok")
elif a == 1:
    print("one")
else:
    print("other")
user = {name: "Ann", age: 30}
items = [1, 2, 3]
```

## Rules when changing code
- Run `npm test` after every change. All tests must pass.
- Add a test for every new feature and every bug fix in `test/compiler.test.js`.
- Add or update an example in `examples/` and a line in `README.md` for every user-facing feature.
- Error messages must say `Line N: ...` and explain how to fix the problem in plain words.
- Use CommonJS (`require`), plain JavaScript, no new dependencies, no build step.
- Keep line endings LF. Do not rewrite files you were not asked to change.
- Never put passwords, tokens or API keys in code. Tests must not use the real network (use the fake `fetch` in `runAsync`).
- Bump the version in `package.json` only when asked to release.

## Git
- Work on `main` in small commits with clear messages, for example `Nile 0.4: string interpolation`.
- The repo is https://github.com/mbabaziblessing/nile. Do not change the git author email.
