# Coding guidelines

## Secrets and sensitive data

- Keep secrets and sensitive data out of code, checked-in configuration, logs, tests, and
  messages. This includes tokens, private keys, passwords, and personal data.
- Personal data includes the owner's private life: the names of real people, and the companies of
  the owner's job search or work. Use placeholders such as `Company A` or `[…]` in tests, examples,
  comments, commit messages and pull requests.
- Limit access to what the change needs.

## Shared library

- When writing or reviewing code, check `senaev-utils` and reuse matching helpers, even for
  simple expressions.
- A helper function, type or constant that already exists in `senaev-utils`, or in another
  package of this repository, must not be written again. Import it from `senaev-utils`; when the
  code exists only in one package and another package needs it, move it to `senaev-utils`.
- Before writing generic code, check the other packages and their dependencies. Use an existing
  solution when possible.
- Use the semantic types from `senaev-utils` where they fit, e.g. `DateString` for a `YYYY-MM-DD`
  day or `PositiveInteger`, instead of a bare primitive or object type.

## Imports and exports

- Keep exports with their definitions. Import symbols directly from the files that define them.

## Test utilities

- A file used only by tests (helper, fake, mock, fixture, setup file) ends in `.test-util.ts`
  (`.test-util.json` for data), and a folder of them is named `test-utils/`.

## Early exits

- Prefer early exits that simplify control flow, such as guard clauses that reduce nesting.
- Prefer a guard clause over a ternary when one branch can exit early and leave the main path
  below it. Use ternary expressions for simple value selection.

## Conditions

- Use a positive check when it makes the branch easier to read.

## Regular expressions

- Prefer standard string methods when they can easily replace a regular expression.

## Function parameters

- Prefer required parameters. When a value can be absent, include `undefined` in the parameter's
  type and have callers pass `undefined` explicitly.
- Keep production function parameters limited to what production callers need. Mock
  dependencies such as timers in tests.
- A function with more than two parameters takes one object with named properties instead.

## Optional properties

- Avoid optional properties (`name?: Type`) unless there is a strong need. Prefer a required
  property with an empty value, such as `[]`, or `null` when the value can be absent.

## Data from outside

Data from outside is everything that our code did not create: the query and body of a request, the
answer of another service, parsed JSON, a file, an environment variable.

- Do not trust it. Take it as `unknown`, and do not give it a type with `as` or a generic parameter:
  that is only a promise, nothing checks it.
- Validate it in one parse function before any other code uses it: first that it is an object
  (`isObject`), then every field that the code needs.
- The parse function returns the final type. Its fields have the exact types that the code expects,
  never `unknown`. The rest of the code uses only this result and trusts it.

```ts
type FileQuery = {
    device: string;
    hash: Sha256Hash;
};

function parseFileQuery(query: unknown): FileQuery | undefined {
    if (!isObject(query)) {
        return undefined;
    }

    const { device, hash } = query;

    if (!isNonEmptyString(device) || !isNonEmptyString(hash)) {
        return undefined;
    }

    return {
        device,
        hash,
    };
}
```

## Comments

- Avoid excessive comments. Write one only when it says something important that the code does not
  already make obvious.
- Do not write a comment for what a name can say.
