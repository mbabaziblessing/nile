# Changelog

## Unreleased
- Extended the gradual checker with record, enum, match and class signatures, imported Nile-module analysis, generic inference and none-narrowing.
- Added Damerau-Levenshtein name suggestions, importer-relative diagnostics and `nile check --json`.
- Added valid checked examples and a full `nile check` reference in docs/TYPES.md.
- Added the gradual core type checker and the `nile check` / `nile run --check` commands.
- Added parsed, erased type annotations, type aliases, union/optional/object/function types and square-bracket generics.
- Added a VS Code extension for Nile syntax highlighting, indentation and snippets.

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
- Added the standard library for text, lists, objects, math, time, JSON and files; see [docs/STDLIB.md](https://github.com/mbabaziblessing/nile/blob/main/docs/STDLIB.md).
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
