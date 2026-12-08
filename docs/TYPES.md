# Nile types

Type annotations are parsed and stored in the syntax tree, but they do not
affect generated JavaScript or runtime behavior yet. Type checking is planned
for the next step (0.8 step B).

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
this step.
