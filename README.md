# Nile

Nile is a small, readable programming language that compiles to JavaScript.

## Install

```sh
npm install -g nile-lang
```

Requires Node.js 18 or newer.

## Quick start

Create `hello.nile`:

```nile
print("Hello, world!")
```

Run it:

```sh
nile check hello.nile
nile run hello.nile
```

Build a standalone JavaScript bundle with `nile build hello.nile`.

## Type checking

Nile supports optional annotations, gradual static checking, and Result-based
error handling:

```nile
fn parse_age(text: string) -> Result[number, string]:
    value = num(text)
    if value < 0:
        return Err("age cannot be negative")
    return Ok(value)

fn next_age(text: string) -> Result[number, string]:
    return Ok(parse_age(text)? + 1)

print(next_age("41"))
```

Check a file without running it:

```sh
nile check hello.nile
```

## Features

- Indentation-based syntax with variables, functions, loops and conditionals
- Lists, objects, string interpolation, and `and`, `or`, `not`, `in`, and `not in`
- Classes with `init`, methods, inheritance, and `super`
- Record types with defaults and optional type annotations
- Data-carrying enum variants, `match` patterns, and deep content comparison with `equals(a, b)`
- Built-in `Result[T, E]`, `Ok`/`Err`, `attempt` and other Result helpers, and postfix `?` error propagation
- Go-style concurrency with `spawn`, `Task[T]`, `await`, `all`, `all_results`, and `race`
- List comprehensions with nested loops, filters, and sequential `await`; use `to_object` for dynamic objects
- Gradual type checking with `nile check`, `nile check --json`, and `nile run --check`
- Optional type annotations and square-bracket generic syntax
- Async/await and HTTP helpers
- Nile-file imports, Node built-ins, and npm package imports
- Standard library for text, lists, objects, math, time, JSON and files
- Line-aware compile errors with source excerpts and suggestions
- Single-file JavaScript builds for Nile modules

List comprehensions support nested loops, filters and sequential `await`:

```nile
squares = [n * n for n in range(5)]
even_squares = [n * n for n in range(10) if n % 2 == 0]
names = ["Ann", "Bo"]
lengths = to_object([[name, len(name)] for name in names])
```

Start asynchronous calls with `spawn` and collect results in input order with
`all`:

```nile
async fn load(id: number) -> number:
    return id

tasks = [spawn load(id) for id in [1, 2, 3]]
values = await all(tasks)
print(values)
```

Record and enum values display as readable text. Use `equals(a, b)` for
deep content comparison; `==` continues to compare lists, objects, records and
enum values by identity.

Nile-file imports are bundled into the build. Node built-ins and npm packages
remain external; install npm packages next to the generated JavaScript file.

```nile
class Dog:
    fn init(self, name):
        self.name = name
    fn speak(self):
        return "{self.name} says woof"

dog = Dog("Rex")
print(dog.speak())
```

```nile
enum Shape:
    Circle(radius)
    Rect(width, height)
    Empty

fn describe(shape):
    match shape:
        Circle(radius):
            return "circle with radius {radius}"
        Rect(width, height):
            return "rectangle {width} by {height}"
        Empty:
            return "empty shape"

print(describe(Shape.Circle(2)))
```

Use `equals(a, b)` to compare lists, objects, records and enum values by
content; `==` compares those values by identity. `nile check` verifies known
record, enum and class signatures, imported Nile modules, Result handling,
generic inference, and supported none-narrowing. Match guards and nested
patterns are not supported yet.

## Documentation

- [Standard library](https://github.com/nile-lang/nile/blob/main/docs/STDLIB.md)
- [Type syntax](https://github.com/nile-lang/nile/blob/main/docs/TYPES.md)
- [Language design](https://github.com/nile-lang/nile/blob/main/docs/DESIGN.md)
- [Roadmap](https://github.com/nile-lang/nile/blob/main/docs/ROADMAP.md)
- [Changelog](https://github.com/nile-lang/nile/blob/main/CHANGELOG.md)

Run `nile check hello.nile` to check a program without executing it, use
`nile check --json hello.nile` for editor-friendly diagnostics, or use
`nile run --check hello.nile` to check before running.

## VS Code extension

The Nile VS Code extension provides syntax highlighting, indentation support,
and snippets for `.nile` files. See the [extension installation instructions](https://github.com/nile-lang/nile/blob/main/editors/vscode/README.md).
