# Handlers for `planner`

"Update", "create" and "delete" mean through the write functions that the generated code gives a handler. `target` is the row found by `target` in the document.

None of them checks anything. The conditions in `errors`, the defaults and the limits are the work of the service, and a handler that did it too would hide a mistake. `probe.adminsOnly` always stops, to check that a handler can use a code that has a condition. `probe.outside` stands for a command that calls an outside service, and calls none.

| Command | The handler |
|---|---|
| `message.send` | Does nothing |
| `project.create` | Creates a `Project` with `name` and `code` from the input, and `name` in lower case as `slug`. Returns its id. It does not set the other fields |
| `project.close` | Updates `target` with `closed` as `true` |
| `project.delete` | Deletes `target` |
| `task.create` | Creates a `Task` from the input, with `actor.id` as `owner_id` when it is missing. Returns its id. It does not set `tags` when they are missing, and never the fields that are not in the input |
| `task.start` | Updates `target` with the status `doing` |
| `task.finish` | Updates `target` with the status `done`, and emits `TaskFinished` with its id. Returns the new `version`. It does not use `category_id` |
| `task.escalate` | Updates `target` with the priority `urgent` |
| `task.assign` | Updates `target` with `owner_id` from the input |
| `task.plan` | Updates `target` with `due_on` from the input |
| `task.setTags` | Updates `target` with `tags` from the input, without checking them |
| `task.attach` | Updates `target` with `attachment` from the input |
| `task.flag` | Updates `target` with the priority `high` |
| `probe.outside` | Updates `target` with the title `called`. Then, unless the priority of `target` is `urgent`, stops with `OutsideBroken` when its status is `open`, `OutsideDown` when it is `doing`, and `OutsideSlow` when it is `done` |
| `probe.values` | Returns the input as it received it |
| `probe.limits` | Does nothing |
| `probe.adminsOnly` | Stops with `NotForMembers`, always |
