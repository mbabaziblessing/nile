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
nile run hello.nile
```

Build a standalone JavaScript bundle with `nile build hello.nile`.

## Features

- Indentation-based syntax with variables, functions, loops and conditionals
- Lists, objects, string interpolation, and `and`, `or`, `not`, `in`, and `not in`
- Classes with `init`, methods, inheritance, and `super`
- Record types with defaults, data-carrying enums, `match`, and deep `equals`
- Async/await and HTTP helpers
- Nile-file imports, Node built-ins, and npm package imports
- Standard library for text, lists, objects, math, time, JSON and files
- Line-aware compile errors with source excerpts and suggestions
- Single-file JavaScript builds for Nile modules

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

## Documentation

- [Standard library](https://github.com/mbabaziblessing/nile/blob/main/docs/STDLIB.md)
- [Language design](https://github.com/mbabaziblessing/nile/blob/main/docs/DESIGN.md)
- [Roadmap](https://github.com/mbabaziblessing/nile/blob/main/docs/ROADMAP.md)
- [Changelog](https://github.com/mbabaziblessing/nile/blob/main/CHANGELOG.md)
