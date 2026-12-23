# Triage labels

The skills speak in terms of five canonical triage roles. This maps them to our Linear team, where `needs-triage` is a status rather than a label.

| Role              | Label             | Status     | Meaning                                  |
| ----------------- | ----------------- | ---------- | ---------------------------------------- |
| `needs-triage`    | none              | `Triage`   | Maintainer needs to evaluate this issue  |
| `needs-info`      | `needs-info`      | `Triage`   | Waiting on reporter for more information |
| `ready-for-agent` | `ready-for-agent` | `Backlog`  | Fully specified, ready for an AFK agent  |
| `ready-for-human` | `ready-for-human` | `Backlog`  | Requires human implementation            |
| `wontfix`         | `wontfix`         | `Canceled` | Will not be actioned                     |

To apply a role, set its label and status, and remove any other role's label in the same update. Leave type labels alone. Assign `ready-for-human` issues to the maintainer.

An issue in `Triage` with none of these labels has never been triaged.

Category roles map to type labels: `bug` is `bug`; `enhancement` is `feature` for a new capability or `improvement` for a change to an existing one. `idea` counts as an enhancement that still needs specifying.
