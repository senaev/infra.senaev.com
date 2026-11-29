# Coding guidelines

## Secrets and sensitive data

- Keep secrets and sensitive data out of code, checked-in configuration, logs, tests, and
  messages. This includes tokens, private keys, passwords, and personal data.
- Limit access to what the change needs.

## Shared library

- Check `senaev-utils` before writing a new utility. Reuse an existing helper if it does what
  you need.

## Imports and exports

- Keep exports with their definitions. Import symbols directly from the files that define them.

## Early exits

- Prefer early exits that simplify control flow, such as guard clauses that reduce nesting.

## String handling

- Prefer string methods such as `startsWith`, `includes`, and `split` over regular expressions
  when they can express the operation clearly.

## Function parameters

- Prefer required parameters. When a value can be absent, include `undefined` in the parameter's
  type and have callers pass `undefined` explicitly.
- Keep production function parameters limited to what production callers need. Mock
  dependencies such as timers in tests.
