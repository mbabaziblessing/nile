# Changelog

## Unreleased
- Added list comprehensions with nested loops, multiple filters, local loop-variable scope and sequential `await`.
- Added `to_object(pairs)` for creating objects from list comprehensions; object comprehensions are planned.
- Added gradual type checking for comprehension element/iterable types and narrowing in filters.
- Added Go-style `spawn` concurrency with `Task[T]` and `await` for async and ordinary functions.
- Added `all`, `all_results`, and `race` task coordination helpers; `sleep(ms)` now returns a task.
- Deferred synchronous task-start errors until await and added clear reporting for failed, unawaited tasks.
- Added gradual checker support for `Task[T]`, spawned calls, task awaiting and task helpers.
- Added the task example, VS Code `spawn` highlighting and snippet, and task documentation.
- Added the built-in generic `Result[T, E]` with `Ok` and `Err` variants.
- Added `is_ok`, `is_err`, `unwrap`, `unwrap_or`, and sync/async-capable `attempt`.
- Added postfix `?` to unwrap `Ok` values or return the original `Err` from a function.
- Added checker support for Result constructors, helpers, propagation and exhaustive matches.
- Added deterministic Result examples and documentation.

## 0.8.0 - 2026-12-09
- Added parsed, erased type annotations, aliases, unions, object/function types, and square-bracket generics.
- Added gradual `nile check` and `nile run --check` commands, plus JSON diagnostics with `nile check --json`.
- Added checking for records, enums, classes, imported Nile modules, constructors and method signatures.
- Added enum match exhaustiveness and unreachable-variant diagnostics.
- Added none-narrowing and generic function type inference.
- Added the VS Code extension for Nile syntax highlighting, indentation and snippets.
- Documented the checker and its remaining limitations in docs/TYPES.md.

## 0.7.0 - 2026-12-09
- Added classes with constructors, methods, async methods, inheritance, and `super`.
- Added record types with optional defaults and parsed-but-not-checked type annotations.
- Added data-carrying enum variants with qualified and bare constructors.
- Added `match` with variant, literal, wildcard, and binding patterns.
- Added the `equals(a, b)` built-in for deep content comparison; `==` remains identity-based for lists, objects, records and enum values.
- Match guards, nested patterns and exhaustiveness checking are not included yet.

## 0.6.0 - 2026-12-09
- Added imports between Nile files with public-name visibility and relative paths.
- Added module caching, circular-import diagnostics and single-file builds.
- Added the standard library for text, lists, objects, math, time, JSON and files; see [docs/STDLIB.md](https://github.com/nile-lang/nile/blob/main/docs/STDLIB.md).
- Added the `in` and `not in` operators for strings, lists and object keys.
- Added Node built-in and npm package imports, including named import aliases and ESM package loading.
- Fixed CLI version output and usage text to read the version from package.json.

## 0.5.0
- Added a real lexer, parser and AST-based code generator.
- Added line, column, source-line, caret and tip diagnostics.
- Preserved the same JavaScript runtime behavior and async entry point.

## 0.4.0
- Added double-quoted string interpolation.
- Added `{{` and `}}` for literal braces.

## 0.3.0
- Added web request built-ins and async/await support.
- Added `get()` and `post()` with JSON and plain-text replies.

## 0.2.0
- Added lists and object literals.
- Added built-ins including `len()`, `range()`, `str()`, `num()` and `keys()`.

## 0.1.0
- Added the first Nile compiler to JavaScript.
- Added variables, `print`, functions, control flow and loops.
