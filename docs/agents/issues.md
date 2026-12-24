# Issues and pull requests

Work is tracked in GitHub issues. Use `gh` for all of it.

## Labels

| Label | Means |
|---|---|
| `bug`, `idea` | Set by the form people fill in |
| `needs-info` | We asked something and are waiting |
| `ready` | Clear enough for a person or an agent to start |
| `good first issue` | Small, and needs no knowledge of the rest |
| `not now` | A fair idea we will not do yet. Say why, then close it |

## Sorting a new issue

1. **Look for the same one.** Link it and close the newer.
2. **A bug:** try it on `staging`, in a throwaway copy. Say what you saw. If you cannot make it happen, ask for one missing thing and add `needs-info`.
3. **An idea:** check it against the [decisions](../decisions/README.md). Then write who it helps and what the smallest version is.
4. **Make it ready:** what is wrong, what should happen, where in the code to look, how to know it works.

Thank people. Never promise a date.

## A pull request

It goes into `staging`. It does one thing, passes the tests, and has a picture if it changes what people see. Try it before you approve it.
