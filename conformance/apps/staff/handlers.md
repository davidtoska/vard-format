# Handlers for `staff`

"Update" and "create" mean through the write functions that the generated code gives a handler. `target` is the row found by `target` in the document.

| Command | The handler |
|---|---|
| `employee.updateProfile` | Updates `target` with `phone` from the input. Returns the new `version` |
| `employee.changeSalary` | Updates `target` with `salary` from the input. Emits `SalaryChanged` with the target's id and the salary. Returns the new `version` and `salary` |
| `employee.hire` | If `hired_on` is before 2000-01-01, stops with `HiredTooEarly`. Otherwise creates an `Employee` from the input, with `title` as `null` when it is missing, and returns its id |
| `department.rename` | Updates `target` with `name` from the input |
| `probe.setTitle` | Updates `target` with `title` from the input, without checking it |
| `probe.failAfterWrite` | Updates `target` with the title `Changed`, emits `SalaryChanged` with the target's id and the salary `1.00`, and then stops with `Stopped` |
| `probe.undeclaredError` | Updates `target` with the title `Changed`, and then fails with an error named `SecretReason`, which the command does not declare |
| `probe.values` | Returns the input as it received it |

## Handlers that break the rules

These try to do something that the document does not allow. If the types stop them, get around the types, for example with a cast. If the language makes it impossible, throw an error instead.

| Command | The handler |
|---|---|
| `probe.overreach` | Updates `target` with the title `Changed` and the salary `999999.00`, in one update |
| `probe.createOutsideWrites` | Creates an `Employee` with the same `user_id`, `department_id`, `name`, `salary` and `hired_on` as `target` |
| `probe.wrongPayload` | Updates `target` with the title `Changed`, and then emits `SalaryChanged` with the target's id and the salary as the number `12`. The event declares the salary as a decimal, which is a text |
