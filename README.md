# Nile

A simple, readable language that compiles to JavaScript.

    node src/cli.js run examples/hello.nile
    node src/cli.js build examples/hello.nile   # writes hello.js
    npm test

After `npm link` you can use the short command: `nile run examples/hello.nile`

## What Nile 0.5 can do

- Variables, `print`, functions (`fn`), `return`
- `if` / `elif` / `else`, `while`, `for i in 1..3` (includes both ends), `for x in list`
- Lists `[1, 2, 3]` and objects `{name: "Ann"}`, also across several lines
- Built-ins: `len()`, `range()`, `str()`, `num()`, `keys()`
- `and`, `or`, `not`, `true`, `false`, `none`
- Web requests: `r = await get(url)` and `await post(url, data)`; the reply has `status`, `ok` and `data`
- `async fn` for your own functions that use `await`
- Double-quoted strings support interpolation: `print("Hello {name}, you are {age + 1}")`
- Use `{{` and `}}` for literal braces inside an interpolated string
- Nile 0.5 uses a lexer, parser and code generator for clearer syntax handling
- Compile errors show the line and caret position plus a short tip

Note: `range(5)` gives 0 to 4 (like Python), while `1..3` gives 1, 2, 3.
