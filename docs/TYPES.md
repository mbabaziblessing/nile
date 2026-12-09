# Nile types

Type annotations are parsed and stored in the syntax tree, but do not affect
generated JavaScript or runtime behavior.

## Parameter, return and variable annotations

Use a colon for parameter and variable types, and `->` for a return type.
Variables need an initializer. Async functions and class methods use the same
syntax; a class method's `self` parameter stays unannotated.

```nile
fn add(a: number, b: number) -> number:
    return a + b

async fn load(id: string) -> Result[number, string]:
    return id

count: number = 0
```

## Type expressions

The built-in type names are `number`, `string`, `bool`, `none`, and `any`.
User-defined type, enum, and class names can also be used.

```nile
fn describe(value: number | string) -> string:
    return str(value)

fn maybeName(name: string?) -> string | none:
    return name

fn inspect(user: {name: string, age: number}) -> bool:
    return user.age >= 18

fn apply(callback: fn(number, string) -> bool) -> bool:
    return callback(1, "nile")

fn grouped(value: (number | string)) -> any:
    return value
```

`T?` is shorthand for `T | none`. Union types use `|`. Parentheses group a
type expression.

## Generics

Generic arguments and function type parameters use square brackets:

```nile
fn first[T](items: list[T]) -> T:
    return items[0]

lookup: map[string, number] = {age: 30}
result: Result[number, string] = make_result()
option: Option[string] = maybe_name()
```

The same square-bracket syntax applies to user-defined generic types such as
`Result[number, string]` and `Option[string]`; Nile does not use angle brackets
for generic arguments.

## Aliases, records and enum fields

A one-line `type Name = ...` declares a type alias. The existing indented
`type Name:` form still declares a runtime record:

```nile
type UserId = number | string

type User:
    id: UserId
    name: string
    age: number = 18
```

Annotations inside record fields and enum variant fields accept the same type
expressions:

```nile
enum Reply:
    Ok(value: map[string, number | none])
    Error(message: string)
```

Record and enum declarations still generate their runtime values. Type aliases,
parameter/return annotations, and variable annotations are erased from
generated JavaScript; they do not validate values or change program output in
the compiler.

## `nile check`

Run `nile check file.nile` to check a program without running it. `nile run
--check file.nile` checks first and stops before execution if it finds
problems. `nile check --json file.nile` prints a JSON array with `file`, `line`,
`column`, `message`, and `tip` fields. The command-line path is preserved for
the entry file; diagnostics in imported Nile files use paths relative to their
importer. Text diagnostics include the source line, caret, and a fix tip.
Checking reports at most 50 problems across the checked files.

The checker is gradual. Unannotated variables and parameters have type `any`;
values from Node and npm imports are also `any`. `any` is compatible with every
type, so the checker reports only mismatches it can establish. Types are
inferred from literals, lists, objects, assignments, records, enums, classes,
and calls to annotated or generic functions.

The checker reports:

- Incompatible initial values for annotated variables.
- Wrong argument counts and known incompatible argument types for Nile
  functions, methods, constructors, enum variants, and standard-library
  functions. Standard-library signatures follow [STDLIB.md](./STDLIB.md).
- Known incompatible return values for functions with a return annotation.
- Invalid known operands to `+`, `-`, `*`, `/`, `%`, `<`, `>`, `<=`, and `>=`.
  `and`, `or`, `not`, `==`, `!=`, and `in` accept any types.
- Unknown names, with Damerau-Levenshtein spelling suggestions. JavaScript
  globals such as `console`, `Math`, `JSON`, `URL`, and `process` are allowed.
- Record constructor counts and annotated fields, and unknown fields on known
  records.
- Enum constructor field types, match variant bindings, non-exhaustive matches
  on known enums, and repeated (unreachable) variants.
- Class constructor and method calls, inherited members, and unknown members
  on known class instances.
- Signatures and diagnostics across imported Nile files. Each imported file is
  checked once per command.

```nile
fn greet(name: string) -> string:
    return "Hello {name}"

greet("Nile") # accepted
greet(42)     # nile check reports a string/number mismatch
```

Unions accept values matching any member. A `list[T]` checks its inferred item
type; object shapes are structural and require every declared field with a
compatible type. Type aliases are resolved. Function types are compatible when
they have the same number of parameters.

`T?` is not accepted where `T` is expected unless the value has been narrowed.
The checker narrows plain variables in the true branch of `x != none`, in the
false branch of `x == none`, in corresponding `elif`/`else` branches, and after
an `if x == none:` guard whose body always returns, breaks, or continues. It
also narrows the right operand of `and` and `or` according to short-circuit
semantics. Member expressions are not narrowed.

Generic function type parameters are inferred from argument types at the call
site. If inference is not possible, the result falls back to `any`.

The checker does not yet support match guards, nested patterns, or checking
Node/npm package APIs. A class field with no annotation or inferable assignment
type remains `any`; exhaustiveness checking is performed only when the matched
value has a known enum type.
