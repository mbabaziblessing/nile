# Nile roadmap

Be realistic: a language that many developers trust is built over months, in small safe steps, with tests at every step. Do the milestones in order. Each milestone ends with all tests passing, updated examples and README, and a release.

| Version | Goal | Why this order |
|---|---|---|
| 0.4 | String interpolation (done) | |
| **0.5** | **Real lexer, parser and AST** | Everything below depends on it |
| 0.6 | Modules, `import`, standard library | Real programs need multiple files and packages |
| 0.7 | `type`, `enum`, `match`, classes | Data modelling and pattern matching |
| 0.8 | Optional types and `nile check` | The TypeScript-style safety net |
| 0.9 | `Result`, `Option`, `spawn`, comprehensions | Errors, concurrency, Python-style conveniences |
| 0.10 | `nile fmt`, `nile test`, REPL, source maps, VS Code extension | The developer experience |
| **1.0** | Spec frozen, docs site, playground, stability promise | Ready for many developers |

## Prompts to paste into Copilot or Claude Code (Agent mode)
Use one prompt at a time. After each: `npm test`, run the examples, then commit.

### 0.5 Stage A: lexer
Read docs/DESIGN.md. Create src/lexer.js that turns Nile source into tokens: identifiers, keywords, numbers, strings (with interpolation parts), operators, brackets, NEWLINE, INDENT and DEDENT. Each token has type, value, line and column. Report errors with line and column. Do not change compile() yet. Add thorough tests in test/lexer.test.js (indentation, comments, strings with quotes, multi-line brackets, tabs error).

### 0.5 Stage B: parser and AST
Create src/parser.js that turns the lexer's tokens into an AST for everything Nile supports today: assignments, fn and async fn, if/elif/else, while, for (range with .. and for-in), return, break, continue, expressions with correct operator precedence, calls, indexing, member access, list and object literals, await, interpolated strings. Define the AST node shapes in a comment at the top of the file. Add tests in test/parser.test.js, including precedence and syntax-error messages with line and column. Do not change compile() yet.

### 0.5 Stage C: code generator
Create src/codegen.js that turns the AST into JavaScript, then make compile() in src/compiler.js use lexer, parser and codegen. Keep the PRELUDE and the async __main wrapper. Every existing test and example must still pass with the same output. Remove the old line-based code only after all tests pass.

### 0.5 Stage D: better errors
Make every syntax error show the file line, a caret under the problem and a short suggestion, like:
`Line 3, column 8: expected ':' after the if condition` followed by the source line and a ^ marker. Add tests. Update README.

### 0.6 Modules and standard library
Read docs/DESIGN.md. Add `import "./other.nile"` and `import {name} from "./other.nile"` for Nile files, and `import x from "package"` for npm and node: modules. Detect circular imports. Add standard library functions for strings, lists, objects, math, time, files and JSON (see the prompts in docs/COPILOT-PROMPTS.md). Add tests and examples with several files.

### 0.7 Types, enums, match, classes
Following docs/DESIGN.md, add `type` declarations, `enum` with data, `match` with patterns and a final `_` case, and `class` with methods. Compile to JavaScript. Add tests and examples. Do not add type checking yet.

### 0.8 Optional types and nile check
Add optional annotations on parameters, return values and variables, with number, string, bool, list, object, none and user types. Add `nile check file.nile`, which reports type errors with line and column but never changes how programs run. Types are erased in the output. Start with basic checks and grow them.

### 0.9 Result, Option, spawn, comprehensions
Add Ok/Err and Some/None helpers with match, a `?` operator for passing errors up, `spawn` for concurrent async tasks, and list comprehensions like `[n * n for n in range(5)]`. Add tests and examples.

### 0.10 Tooling
Add `nile fmt` (a formatter), `nile test` (runs `test "name":` blocks), `nile repl`, `nile init`, and source maps so runtime errors show .nile line numbers. Then create a VS Code extension folder `editors/vscode` with syntax highlighting for .nile files.

### 1.0 Release checklist
Write docs/SPEC.md (the complete language reference), a docs website page per feature, a CONTRIBUTING.md, a CHANGELOG.md and a "try Nile" playground for the website. Review every error message. Freeze the syntax and publish 1.0.0.
