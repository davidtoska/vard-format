# Handlers for `casework`

"Update", "create" and "delete" mean through the write functions that the generated code gives a handler. `target` is the row found by `target` in the document.

| Command | The handler |
|---|---|
| `case.report` | Creates a `Case` with `title` and `category_id` from the input (`null` when it is missing) and `actor.id` as `owner_id`. Emits `CaseReported` with the id and the title. Returns the id |
| `case.addPhoto` | Creates a `CasePhoto` from the input. Returns its id |
| `case.close` | Updates `target` with the status `closed` and `resolution` from the input, without checking it |
| `case.addNote` | Creates a `CaseNote` from the input |
| `case.delete` | Deletes `target` |
| `user.delete` | Deletes `target` |
| `case.flag` | Updates `target` with priority 1 |
