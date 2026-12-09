# Nile language design (draft 1)

Nile is a readable, safe, practical language that compiles to JavaScript. It takes the best ideas from five languages and runs on the biggest ecosystem there is (Node.js, browsers and npm).

## What "combining five languages" means
Nile cannot run Python and TypeScript code side by side. What it can do is take the best *ideas* of each language into one consistent language, and compile to JavaScript so the same program runs in browsers, on servers and in command-line tools, and can use any npm package.

| Language | What Nile takes from it |
|---|---|
| **Python** | Clean, indentation-based syntax with no semicolons or braces. Readable keywords (`and`, `or`, `not`, `in`). Built-in `range`, list and object comprehensions, slicing. String interpolation (done in 0.4). |
| **JavaScript** | Runs everywhere JavaScript runs. `async` / `await`. JSON-style objects and lists. Import any npm package and Node built-in (implemented in 0.6). Classes with methods and single inheritance (implemented in 0.7). |
| **TypeScript** | Optional type annotations, record types, `type` aliases, generics, and `nile check`, which finds mistakes before the program runs. The gradual checker, including records, enums, classes, imported Nile modules, generic inference and none-narrowing, is implemented in 0.8. |
| **Rust** | `enum` with data and `match` (pattern matching), plus `Result` for errors instead of surprise exceptions. |
| **Go** | One tool for everything (`nile run`, `build`, `test`, `fmt`, `check`). Built-in test runner. Simple concurrency with `spawn`. Fast, simple builds. |

## Principles
1. **Readable first.** If two designs work, pick the one a beginner can read.
2. **Types are optional.** You can write quick scripts with no types, then add types as a project grows.
3. **No surprises.** One obvious way to do common things. Errors are values you handle (`Result`), not hidden jumps.
4. **JavaScript is the foundation.** Everything compiles to plain modern JavaScript, so there is nothing new to install to run it.
5. **Stable.** After version 1.0, programs that worked keep working (semantic versioning).

## Draft syntax (illustrative: to be refined with tests before it is final)

```
# Python-style basics, with interpolation
name = "Ann"
print("Hello {name}")
squares = [n * n for n in range(5)]

# TypeScript-style optional types
type User:
    name: string
    age: number

fn greet(user: User) -> string:
    return "Hello {user.name}"

# Rust-style enums and pattern matching
enum Shape:
    Circle(radius: number)
    Rect(w: number, h: number)

fn area(s: Shape) -> number:
    match s:
        Circle(r):
            return 3.14159 * r * r
        Rect(w, h):
            return w * h

# Rust-style errors as values
fn parse_age(text: string) -> Result<number, string>:
    n = num(text)
    if n is NaN:
        return Err("not a number: {text}")
    return Ok(n)

# JavaScript-style imports of npm packages and Node modules
import path from "node:path"
import {readFile} from "node:fs/promises"
import express from "express"

# Go-style concurrency and tests
async fn main():
    spawn fetch_all(urls)

test "area of a rectangle":
    assert area(Rect(2, 3)) == 6
```

Nile-file imports and imports of Node built-ins and npm packages are
implemented in 0.6.

Classes, methods, constructors and single inheritance are implemented in 0.7.

Record types with positional construction and defaults, data-carrying enums,
and `match` with literal, variant, wildcard and binding patterns are implemented
in 0.7. Type annotations are parsed but not checked. Match guards, nested
patterns and exhaustiveness checking are not implemented.

In 0.8 step A, function, variable, record-field and enum-field annotations,
type aliases, and type expressions were added to the AST and erased from
generated JavaScript. Generic arguments and generic function parameters use
square brackets: `list[number]` and `fn first[T](items: list[T]) -> T:`.

Milestone 0.8 is complete: `nile check` adds gradual checking for annotated
variables, functions, standard-library calls, operators, unknown names,
records, enums, matches, classes and imported Nile modules. Unannotated values
and Node/npm imports are `any`. Generic calls infer type parameters from
arguments, and optional values are narrowed in supported `none` checks and
short-circuit expressions.

Remaining type-checking work includes match guards, nested patterns, more
complete flow analysis, and type information for Node/npm package APIs.

`Result[T, E]`, its `Ok(value)` and `Err(error)` variants, the Result helpers,
and postfix `?` propagation are implemented in 0.9 step A. `Option` is
represented by `T?` and `none`; it is not a separate enum. Lambdas are not part
of the language yet. The `?` operator is available only inside functions and
returns the original `Err` value from the enclosing function.

Go-style task concurrency is implemented in 0.9 step B. `spawn` starts a
function call and returns a `Task[T]`; `await` retrieves its result. The
`all`, `all_results`, and `race` helpers coordinate task lists. A failed task
that is never awaited reports a Nile error instead of a raw Node rejection.

List comprehensions are implemented in 0.9 step C, including nested `for`
clauses, filters, and sequential `await`. Object comprehensions are planned;
use a list comprehension with `to_object(pairs)` in the meantime.

## Tooling (what makes a language usable by many people)
- `nile run`, `nile run --check`, `nile build`, `nile check`, `nile test`, `nile fmt`, `nile repl`, `nile init`
- Source maps, so errors point at `.nile` lines even in the JavaScript output
- VS Code extension: syntax highlighting first, then a language server (errors, autocomplete, go-to-definition)
- A standard library: strings, lists, objects, math, time, files, JSON, HTTP
- Packages through npm (Nile packages are npm packages)
- A documentation website and an online playground

## Open questions (decide before 1.0)
- Mutable by default (like Python) or immutable by default with `mut` (like Rust)?
- Should `nile check` be strict by default?
- Package naming and a standard-library layout.
