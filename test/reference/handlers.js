// The handlers described in conformance/apps/*/handlers.md.
export const staff = {
  "employee.updateProfile": ({ tx, input, target }) => ({
    version: tx.Employee.update(target.id, { phone: input.phone }),
  }),
  "employee.changeSalary": ({ tx, input, target, emit }) => {
    const version = tx.Employee.update(target.id, { salary: input.salary });
    emit("SalaryChanged", { employee_id: target.id, salary: input.salary });
    return { version, salary: input.salary };
  },
  "employee.hire": ({ tx, input, fail }) => {
    if (input.hired_on < "2000-01-01") fail("HiredTooEarly");
    return { employee_id: tx.Employee.create({ title: null, ...input }) };
  },
  "department.rename": ({ tx, input, target }) => {
    tx.Department.update(target.id, { name: input.name });
  },
  "probe.overreach": ({ tx, target }) => {
    tx.Employee.update(target.id, { title: "Changed", salary: "999999.00" });
  },
  "probe.createOutsideWrites": ({ tx, target }) => {
    const { user_id, department_id, name, salary, hired_on } = target;
    tx.Employee.create({ user_id, department_id, name, salary, hired_on });
  },
  "probe.setTitle": ({ tx, input, target }) => {
    tx.Employee.update(target.id, { title: input.title });
  },
  "probe.failAfterWrite": ({ tx, target, emit, fail }) => {
    tx.Employee.update(target.id, { title: "Changed" });
    emit("SalaryChanged", { employee_id: target.id, salary: "1.00" });
    fail("Stopped");
  },
  "probe.undeclaredError": ({ tx, target, fail }) => {
    tx.Employee.update(target.id, { title: "Changed" });
    fail("SecretReason");
  },
  "probe.wrongPayload": ({ tx, target, emit }) => {
    tx.Employee.update(target.id, { title: "Changed" });
    emit("SalaryChanged", { employee_id: target.id, salary: 12 });
  },
  "probe.values": ({ input }) => input,
};

export const casework = {
  "case.report": ({ tx, input, actor, emit }) => {
    const case_id = tx.Case.create({ category_id: null, ...input, owner_id: actor.id });
    emit("CaseReported", { case_id, title: input.title });
    return { case_id };
  },
  "case.addPhoto": ({ tx, input }) => ({ photo_id: tx.CasePhoto.create(input) }),
  "case.close": ({ tx, input, target }) => {
    tx.Case.update(target.id, { status: "closed", resolution: input.resolution });
  },
  "case.addNote": ({ tx, input }) => {
    tx.CaseNote.create(input);
  },
  "case.delete": ({ tx, target }) => tx.Case.delete(target.id),
  "user.delete": ({ tx, target }) => tx.User.delete(target.id),
  "case.flag": ({ tx, target }) => {
    tx.Case.update(target.id, { priority: 1 });
  },
};

export const planner = {
  "project.create": ({ tx, input }) => ({ project_id: tx.Project.create({ ...input, slug: input.name.toLowerCase() }) }),
  "project.close": ({ tx, target }) => {
    tx.Project.update(target.id, { closed: true });
  },
  "project.delete": ({ tx, target }) => tx.Project.delete(target.id),
  "task.create": ({ tx, input, actor }) => ({ task_id: tx.Task.create({ owner_id: actor.id, ...input }) }),
  "task.start": ({ tx, target }) => {
    tx.Task.update(target.id, { status: "doing" });
  },
  "task.finish": ({ tx, target, emit }) => {
    const version = tx.Task.update(target.id, { status: "done" });
    emit("TaskFinished", { task_id: target.id });
    return { version };
  },
  "task.escalate": ({ tx, target }) => {
    tx.Task.update(target.id, { priority: "urgent" });
  },
  "task.assign": ({ tx, input, target }) => {
    tx.Task.update(target.id, { owner_id: input.owner_id });
  },
  "task.plan": ({ tx, input, target }) => {
    tx.Task.update(target.id, { due_on: input.due_on });
  },
  "task.setTags": ({ tx, input, target }) => {
    tx.Task.update(target.id, { tags: input.tags });
  },
  "task.attach": ({ tx, input, target }) => {
    tx.Task.update(target.id, { attachment: input.attachment });
  },
  "task.flag": ({ tx, target }) => {
    tx.Task.update(target.id, { priority: "high" });
  },
  "probe.outside": ({ tx, target, fail }) => {
    tx.Task.update(target.id, { title: "called" });
    if (target.priority !== "urgent") fail({ open: "OutsideBroken", doing: "OutsideDown", done: "OutsideSlow" }[target.status]);
  },
  "probe.values": ({ input }) => input,
  "probe.adminsOnly": ({ fail }) => fail("NotForMembers"),
};
