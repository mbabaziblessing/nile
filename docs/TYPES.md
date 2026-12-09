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
task: Task[number] = spawn first([1, 2])
```

The same square-bracket syntax applies to the built-in `Result` and `Task` and
to user-defined generic types; Nile does not use angle brackets for generic
arguments. Optional values use `T?` and `none`, not an `Option` enum.

## `Result` and postfix `?`

`Result[T, E]` is a built-in generic enum. `Ok(value)` carries a successful
value, and `Err(error)` carries an error. Both variants can be matched by bare
or qualified name:

```nile
fn parse_number(text: string) -> Result[number, string]:
    value = num(text)
    if value != value:
        return Err("not a number")
    return Ok(value)

fn increment(text: string) -> Result[number, string]:
    value = parse_number(text)?
    return Ok(value + 1)

match increment("41"):
    Ok(value):
        print(value)
    Err(message):
        print(message)
```

Postfix `?` unwraps an `Ok` value. On `Err`, it immediately returns that same
Result from the enclosing function. It works in nested expressions and async
functions, but not at top level. It is separate from the optional type marker:
`string?` in a type means `string | none`; `result?` in an expression
propagates a Result.

The standard library provides `is_ok`, `is_err`, `unwrap`, `unwrap_or`, and
`attempt`. `attempt(f, args...)` returns `Ok(value)` or `Err(message)` if the
call throws. For async functions it returns a promise that resolves to a
Result, so write `await attempt(async_fn, args...)`.

## Tasks and `spawn`

`spawn` is a prefix expression that must be followed by a function call:

```nile
async fn load_page(url: string) -> string:
    return await fetch_text(url)

task: Task[string] = spawn load_page("/home")
page: string = await task
```

`spawn` starts the call and returns `Task[T]`, where `T` is the function's
declared return type (or `any` when it is unknown). It works for both async and
ordinary functions. Synchronous exceptions thrown during the call are saved
and rethrown when the task is awaited. Awaiting `Task[T]` produces `T`; using
the task where its result is expected without `await` is an error.

`sleep(ms)` also returns `Task[none]`. The `all`, `all_results`, and `race`
helpers accept a list of tasks and return tasks themselves:

```nile
tasks: list[Task[number]] = [spawn work(1), spawn work(2)]
values: list[number] = await all(tasks)
results: list[Result[number, string]] = await all_results(tasks)
winner: number = await race(tasks)
```

`all` preserves input order and propagates the first failure.
`all_results` preserves input order while converting each success or failure
to `Ok(value)` or `Err(message)`; it does not throw for task failures.
`race` returns the first completed task's result. An unawaited failed task
reports `Nile error: task failed: <message>` and sets the process exit code to
1 rather than producing a raw Node stack trace.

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
    Success(value: map[string, number | none])
    Failure(message: string)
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

List comprehensions have type `list[T]`, where `T` is inferred from the
element expression. The loop variable is local to the comprehension and gets
the iterable's item type: `list[T]` yields `T`, text yields `string`, ranges
yield `number`, and `any` yields `any`. Known non-iterable types are reported.
Filters are checked like other expressions; supported none-narrowing applies
to the element and later clauses after a true filter.

```nile
items: list[number] = [n * n for n in range(5) if n != 2]
names: list[string] = [user.name for user in users if user != none]
lengths = to_object([[name, len(name)] for name in names])
```

`await` inside a list comprehension is evaluated one item at a time and is
allowed at top level or inside an async function. Postfix `?` is not supported
inside a comprehension because it would return from the enclosing function
mid-iteration; handle the Result outside the comprehension. Object
comprehensions are planned; use `to_object` with a list comprehension.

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
- `Result[T, E]` constructors and matches, return compatibility for annotated
  Result functions, and `?` expressions. The `?` operator must be used inside
  a function whose return type is `Result` or `any`; its error type must fit
  the enclosing Result's error type.
- The default value passed to `unwrap_or` must fit the Result's value type.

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
value has a known enum type. `attempt` returns a Result whose value type is
inferred from a known function signature; otherwise it is `any`. `?` does not
perform any additional narrowing beyond extracting the Result's value type.
