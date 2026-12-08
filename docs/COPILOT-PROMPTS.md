# Ready-to-paste prompts for Copilot or Claude Code

Open the `nile-lang` folder in VS Code, open the Copilot (or Claude Code) chat, and paste one prompt at a time. After each one run `npm test`, then `nile run examples/<file>.nile`, then commit.

---

## 1. String interpolation
Add string interpolation to Nile. Inside a double-quoted string, `{expression}` should insert the value, so `print("Hello {name}, you are {age + 1}")` works. Use `{{` and `}}` for literal braces. Single-quoted strings stay plain. Compile to JavaScript template literals, and escape backticks and `${` in the string. Add tests (including nested quotes inside braces and an unclosed brace error with a line number), add `examples/strings.nile`, and update README.md.

## 2. Files
Add built-in functions `read_file(path)`, `write_file(path, text)`, `append_file(path, text)`, `file_exists(path)` and `list_files(folder)` to the prelude, using Node's `fs`. Reading a missing file must give a clear Nile error that includes the path. Tests must use a temporary folder and clean up. Add `examples/files.nile` and update README.md.

## 3. Strings, lists and `in`
Add the `in` and `not in` operators (`if "a" in name`, `if 3 in items`, `if "id" in user`). Add built-ins `upper(s)`, `lower(s)`, `split(s, sep)`, `join(list, sep)`, `replace(s, a, b)`, `trim(s)`, `sorted(list)`, `reverse(list)`. Add tests and `examples/strings.nile`.

## 4. Imports
Add `import "./helpers.nile"` so one Nile file can use functions from another. Imported files are compiled and run once, relative to the importing file. Detect circular imports and report them clearly. Add tests using temporary files and an example with two files.

## 5. Command line
Add `nile --version`, `nile --help`, `nile repl` (type one line at a time and see the result) and `nile init <name>` (creates a folder with `hello.nile` and a short README). Keep `nile run` and `nile build` working. Add tests for the pure parts.

## 6. Classes
Add simple classes: `class Dog:` with an `init(self, name)` method and other methods, created with `Dog("Rex")`, using `self.name`. Compile to JavaScript classes. Add tests and `examples/classes.nile`.

## 7. Real lexer and parser (big step, do it in stages)
Stage A: write `src/lexer.js` that turns source into tokens (with line and column, INDENT and DEDENT tokens). Do not change the compiler yet. Add lexer tests.
Stage B: write `src/parser.js` that turns tokens into an AST. Add parser tests.
Stage C: write `src/codegen.js` that turns the AST into JavaScript, and make `compile()` use lexer, parser and codegen. All existing tests and examples must still pass, with the same output.
Stage D: improve error messages with line, column and a short code excerpt.
Do one stage at a time and stop after each so I can review.

## 8. Publishing a new version
Update the version in package.json to the next number, add a short `CHANGELOG.md` entry, run `npm test`, and show me the commands to commit, tag (`git tag vX.Y.Z`), push and run `npm publish`. Do not run npm publish yourself.

---

## Prompt for the Base44 website
Update the Nile language website. Add a GitHub button linking to https://github.com/mbabaziblessing/nile, change the install section to `npm install -g nile-lang`, show the real `nile run hello.nile` example, add a Docs page listing the syntax (variables, functions, loops, lists, objects, web requests), and keep the existing dark teal design.
