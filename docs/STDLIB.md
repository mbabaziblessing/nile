# Nile standard library

These functions are available in every Nile program without an import.

## Text

| Signature | Description | Example |
|---|---|---|
| `upper(s)` | Returns the text in uppercase. | `print(upper("nile"))` |
| `lower(s)` | Returns the text in lowercase. | `print(lower("NILE"))` |
| `trim(s)` | Removes whitespace from both ends of text. | `print(trim("  Nile  "))` |
| `split(s, sep)` | Splits text at each separator into a list. | `parts = split("a,b", ",")` |
| `join(list, sep)` | Joins list items into text with a separator. | `print(join(["a", "b"], "-"))` |
| `replace(s, a, b)` | Replaces every occurrence of `a` in text with `b`. | `print(replace("a-a", "a", "x"))` |
| `starts_with(s, prefix)` | Reports whether text starts with a prefix. | `print(starts_with("nile", "ni"))` |
| `ends_with(s, suffix)` | Reports whether text ends with a suffix. | `print(ends_with("nile", "le"))` |

## Lists and objects

| Signature | Description | Example |
|---|---|---|
| `sorted(list)` | Returns a new sorted list, sorting numbers numerically. | `print(sorted([10, 2, 1]))` |
| `reverse(list)` | Returns a reversed copy of a list. | `print(reverse([1, 2, 3]))` |
| `sum(list)` | Adds the items in a numeric list. | `print(sum([1, 2, 3]))` |
| `min(list)` | Returns the smallest item, or `none` for an empty list. | `print(min([3, 1, 2]))` |
| `max(list)` | Returns the largest item, or `none` for an empty list. | `print(max([3, 1, 2]))` |
| `first(list)` | Returns the first item, or `none` for an empty list. | `print(first(["a", "b"]))` |
| `last(list)` | Returns the last item, or `none` for an empty list. | `print(last(["a", "b"]))` |
| `unique(list)` | Returns a list with duplicate values removed, preserving first occurrence order. | `print(unique([1, 1, 2]))` |
| `map(list, fn)` | Calls a function on each item and returns the mapped list. | `print(map([1, 2], double))` |
| `filter(list, fn)` | Returns items for which a function returns a truthy value. | `print(filter([1, 2], positive))` |
| `find(list, fn)` | Returns the first matching item, or `none` if there is no match. | `print(find([1, 2], positive))` |
| `values(obj)` | Returns an object's values as a list in property order. | `print(values({name: "Ann"}))` |
| `to_object(pairs)` | Builds an object from a list of `[key, value]` pairs. | `lookup = to_object([[name, len(name)] for name in names])` |

Define `double` and other callback functions with `fn name(item): ...`.
Use `to_object` with a list comprehension when building an object dynamically;
object comprehensions are planned.

## Equality

| Signature | Description | Example |
|---|---|---|
| `equals(a, b)` | Compares lists, objects, records and enum values recursively by content. | `print(equals([1, {id: 2}], [1, {id: 2}]))` |

The `==` operator still compares lists, objects, records and enum values by
identity. Use `equals(a, b)` when their contents should be compared.

## Results

`Result[T, E]` is a built-in enum with `Ok(value)` and `Err(error)` variants.
Both variants print with their field names and work with `match` and `equals`.

| Signature | Description | Example |
|---|---|---|
| `is_ok(result)` | Reports whether a Result is `Ok`. | `print(is_ok(Ok(5)))` |
| `is_err(result)` | Reports whether a Result is `Err`. | `print(is_err(Err("failed")))` |
| `unwrap(result)` | Returns the `Ok` value, or throws a Nile error showing the `Err` value. | `value = unwrap(Ok(5))` |
| `unwrap_or(result, default)` | Returns the `Ok` value or the supplied default. | `value = unwrap_or(Err("failed"), 0)` |
| `attempt(fn, args...)` | Calls a function and returns `Ok(value)` or `Err(message)` if it throws. For async functions it returns a promise resolving to a Result. | `reply = await attempt(read_file_async, "notes.txt")` |

Use postfix `?` inside a function to return an `Err` immediately or extract an
`Ok` value. See [TYPES.md](./TYPES.md) for examples and checking behavior.

## Math

| Signature | Description | Example |
|---|---|---|
| `abs(x)` | Returns the absolute value. | `print(abs(-3))` |
| `round(x)` | Rounds to the nearest integer using JavaScript rounding rules. | `print(round(2.4))` |
| `floor(x)` | Rounds down to the next integer. | `print(floor(2.9))` |
| `ceil(x)` | Rounds up to the next integer. | `print(ceil(2.1))` |
| `sqrt(x)` | Returns the square root. | `print(sqrt(9))` |
| `pow(a, b)` | Raises `a` to the power `b`. | `print(pow(2, 3))` |
| `random()` | Returns a pseudorandom number from 0 inclusive to 1 exclusive. | `n = random()` |
| `random_int(a, b)` | Returns a pseudorandom integer from `a` through `b`, inclusive. | `n = random_int(1, 6)` |
| `PI` | The mathematical constant pi. | `print(PI)` |

## Time

| Signature | Description | Example |
|---|---|---|
| `now()` | Returns the current time in milliseconds since the Unix epoch. | `started = now()` |
| `today()` | Returns the current UTC date as `YYYY-MM-DD` text. | `print(today())` |
| `sleep(ms)` | Returns a `Task[none]` that completes after the given milliseconds. | `await sleep(500)` |

## Tasks

`spawn function_name(arguments)` starts the call immediately and returns a
`Task[T]`. A task can be awaited to get its result. Synchronous errors thrown
while starting the call are captured and rethrown when awaited. A failed task
that is never awaited prints a Nile error and sets the process exit code to 1.

| Signature | Description | Example |
|---|---|---|
| `all(tasks)` | Returns a task for all results, in input order; the first failure is thrown. | `values = await all(tasks)` |
| `all_results(tasks)` | Returns a task for ordered `Ok(value)` / `Err(message)` results and does not throw for task failures. | `results = await all_results(tasks)` |
| `race(tasks)` | Returns a task for the result of the first task to finish. | `winner = await race(tasks)` |

These helpers accept lists of tasks. `all` and `race` propagate a task failure
when their returned task is awaited; `all_results` converts each task failure
to `Err` with the error text.

## JSON

| Signature | Description | Example |
|---|---|---|
| `from_json(text)` | Parses JSON and reports the parser's reason if the text is invalid. | `user = from_json('{"id":7}')` |
| `to_json(value)` | Returns pretty-printed JSON text. | `print(to_json({ok: true}))` |

## Files

File functions are synchronous and use Node.js file access; path failures include the path in a Nile error.

| Signature | Description | Example |
|---|---|---|
| `read_file(path)` | Reads a UTF-8 file and reports a clear error if it cannot be read. | `text = read_file("notes.txt")` |
| `write_file(path, text)` | Writes UTF-8 text, replacing existing file contents. | `write_file("notes.txt", "hello")` |
| `append_file(path, text)` | Appends UTF-8 text to a file, creating it if needed. | `append_file("notes.txt", "!")` |
| `file_exists(path)` | Reports whether a file or folder exists. | `print(file_exists("notes.txt"))` |
| `list_files(folder)` | Returns names in a folder and reports a clear error if it cannot be read. | `names = list_files("examples")` |
| `make_folder(path)` | Creates a folder and any missing parent folders. | `make_folder("data/cache")` |
| `delete_file(path)` | Deletes a file and reports a clear error if it cannot be deleted. | `delete_file("notes.txt")` |

## Other built-ins

| Signature | Description | Example |
|---|---|---|
| `print(...values)` | Writes values to standard output, separated by spaces. | `print("Hello", "Nile")` |
| `len(value)` | Returns the length of a list, text or object. | `print(len([1, 2]))` |
| `range(a)` / `range(a, b)` | Returns integers from 0 to `a` exclusive, or `a` to `b` exclusive. | `print(range(3))` |
| `str(value)` | Converts a value to text. | `print(str(42))` |
| `num(value)` | Converts a value to a number. | `print(num("42"))` |
| `keys(obj)` | Returns an object's keys as a list. | `print(keys({id: 7}))` |
| `get(url, headers)` | Makes an asynchronous GET request and returns status, ok and parsed-or-text data. | `reply = await get(url)` |
| `post(url, body, headers)` | Makes an asynchronous JSON POST request and returns status, ok and parsed-or-text data. | `reply = await post(url, {id: 7})` |

## Membership

`value in container` and `value not in container` are comparison operators.
For text, they test substring membership; for lists, item membership; and for
objects, own-key membership.

```nile
print("ile" in "Nile")
print(3 in [1, 2, 3])
print("id" in {id: 7})
print("name" not in {id: 7})
```
