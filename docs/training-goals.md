# Training goals

RepLab supports one optional, self-selected goal: completed workout sessions per
calendar week. Choose 1–14 sessions or clear the setting in **Settings → Profile
& preferences**.

The Today card compares the goal with completed sessions whose start date falls
in the current Monday–Sunday week in the account's saved timezone. Active and
abandoned sessions do not count. The goal can be changed or cleared at any time.

This is a tracking preference, not a recommendation or a training prescription.
RepLab does not automatically create a schedule, change a routine, or infer
readiness from the target. An unset goal remains `null`; it is never interpreted
as zero.

The value is stored on the owner-scoped account row with a database constraint,
included in the full JSON export, and removed with account deletion. Importing a
backup does not replace the destination account's profile preferences; users
can review the goal separately in Settings.
