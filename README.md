# RepLab

Track your training. Understand your performance.

RepLab is a mobile-first strength training tracker in development. This repository contains the [draft product and engineering specification](docs/spec.md) and a working, browser-only demo with fictional training data.

## Run locally

Requires Node.js 20+ and npm. The demo has no external dependencies.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Use **Train** to start a starter routine or an empty session, try the optional check-in, and complete sets. The demo saves drafts and workouts in this browser. Use **History** to review finished sessions and **Progress** to compare estimated 1RM by sleep, energy, or caffeine. **Demo settings** clears your demo entries.

Use fictional values only. Sample workouts and local demo entries are shown together and labelled in History and in the comparison source table.

```sh
npm test
```

The tests cover routine snapshots, metric validation, estimated 1RM and observational grouping. The demo uses a small npm-driven Node server and browser modules. The proposed Next.js application, auth, database, observational experiments, export and production deployment remain part of the MVP roadmap.

The license is pending confirmation.
