# Changelog

## Unreleased
- Added Nile-file imports with public-name visibility and relative paths.
- Added module caching, circular-import diagnostics and single-file builds.
- Added CLI `--version` and `--help` options using the package version.
- Added standard-library helpers for text, lists, objects, math, time, JSON and files.
- Added `in` and `not in` membership operators for strings, lists and object keys.
- Added Node built-in and npm package imports, including named import aliases and ESM package loading.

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
