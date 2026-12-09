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

`nile check file.nile` checks a program without running it. `nile run --check
file.nile` checks first and stops before execution if it finds problems.
Diagnostics include the source line, column, caret and a suggestion; checking
reports up to 50 problems.

The checker is gradual: unannotated variables and parameters have type `any`,
so they do not produce type errors. It infers types from literals, lists,
objects, assignments and calls to annotated functions. It checks annotated
variable values, user-function call arity and annotated arguments, annotated
return values, selected arithmetic and comparison operators, and unknown names
with spelling suggestions. It also checks standard-library calls against their
documented signatures.

```nile
fn greet(name: string) -> string:
    return "Hello {name}"

greet("Nile") # accepted
greet(42)     # nile check reports a string/number mismatch
```

Unions accept values matching any member, `list[T]` checks each inferred item
type, and object shapes are structural: required fields must exist and have
compatible types. Type aliases are resolved. Generic type parameters are
treated as `any`, and function types are compared by parameter count.

There is no `none`-narrowing yet: `T?` is accepted where `T` is expected, even
though the value could be `none`. Values from imports are treated as `any`.
Record, enum and class checking, and following Nile-file imports into other
files, are deferred to step B2.
