# Nile

A simple, readable language that compiles to JavaScript.

    node src/cli.js run examples/hello.nile
    node src/cli.js build examples/hello.nile   # writes hello.js
    npm test

After `npm link` you can use the short command: `nile run examples/hello.nile`

## What Nile can do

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
- Import Nile files with `import "./helpers.nile"` or select names with `import {greet} from "./helpers.nile"`
- Imported modules run once, resolve paths relative to their importer, and bundle into one JavaScript file with `build`
- Import Node built-ins and npm packages with default or named imports, including `as` aliases
- Standard library functions cover text, lists, objects, math, time, JSON and files

Note: `range(5)` gives 0 to 4 (like Python), while `1..3` gives 1, 2, 3.

### Modules

Nile-file imports run the imported module and expose its public top-level functions
and variables. Names beginning with `_` are private.

```nile
import "./helpers.nile"
import {greet, pi} from "./math_helpers.nile"
```

Run or build the entry file with `node src/cli.js run main.nile` or
`node src/cli.js build main.nile`. A build includes imported Nile modules in the
generated JavaScript file.

See the [standard library reference](./docs/STDLIB.md) for all built-ins.

### Node and npm imports

```nile
import path from "node:path"
import {createHash as hash} from "node:crypto"
import express from "express"
```

Install npm packages with `npm install <package>` in your project folder. When
you build a Nile program, Nile-file imports are bundled, but Node and npm
imports remain external. Install those packages next to the generated
JavaScript file so Node can resolve them when the bundle runs.
