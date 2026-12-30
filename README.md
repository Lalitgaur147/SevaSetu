# SevaSetu

A mobile-first Progressive Web App (PWA) for coordinated volunteering, spiritual-practice tracking and group-level reporting. Developed as a practical community-management project for a devotional centre in Delhi, India.

## What it solves

SevaSetu replaces scattered reminders and manual weekly score sheets with a shared workflow. Volunteers log their practice and assigned services, while authorized leaders can review relevant submissions and follow up on overdue work.

## Features

- **Role-based access:** Head, Facilitator, Management, Class Coordinator, Group Leader and Personal roles, with class-specific reporting.
- **Daily Sadhana:** Seven activity fields, a 175-point daily score, and daily, weekly, monthly and custom-range reports.
- **Reporting:** Individual drill-down, consolidated group tables, spreadsheet exports, copyable score rows and print/PDF views.
- **Seva scheduling:** One-time and recurring assignments, due-date reminders, overdue escalation and completion history.
- **Notifications:** Opt-in device alerts and server-scheduled follow-ups, including individual facilitator rules.
- **Account management:** Verified-email sign-in, Head approval and role-aware account controls.
- **PWA experience:** Installable mobile interface, animated loading screen and automatic background data preloading.

## Architecture

| Layer | Technology |
| --- | --- |
| UI | HTML, CSS, JavaScript, PWA manifest and service worker |
| API | Cloudflare Workers |
| Persistence | Cloudflare D1 (SQLite) |
| Authentication | Firebase Authentication; server-side JWT signature and claims verification |
| Scheduled jobs | Cloudflare Cron Triggers; Web Push |
| Reporting | Client-side spreadsheet generation and printable reports |
| Tests | Node.js test scripts, in-memory SQLite and simulated authentication |

The UI requests a lightweight Daily payload on startup, then fetches the rest of the authorized data in the background. The Worker verifies identity and checks reporting/assignment scope before exposing or modifying data. The five-minute scheduler processes recurring services and reminder checks.

## Run the automated tests

Prerequisites: Node.js 24+, npm, and OpenSSL (used to generate temporary test certificates).

```bash
npm ci
npm run build
npm test
```

Tests cover role and class isolation, approval, scoring, spreadsheet reports, recurrence, notifications, Head transfer, JWT validation and background preloading. They use synthetic records, not real member data.

## Deploy an independent demo

1. Copy `wrangler.example.json` to `wrangler.json`. Create your own Cloudflare Worker, D1 database and Firebase project; replace all placeholders.
2. Apply `schema.sql` to the new empty D1 database. The Worker initializes additional feature tables and columns.
3. Configure Firebase Email/Password authentication and authorized domains. Create and verify your own Head email before first login, and set `OWNER_EMAIL` to its exact address.
4. In the empty D1 demo database only, create the initial Head record:

   ```sql
   INSERT INTO members (id, name, grp, team, roles, active)
   VALUES ('demo-head', 'Demo Head', '', '', 'area', 1);
   ```

5. Build and deploy using your own authorized Cloudflare account. Optional push notifications require a separately configured VAPID key stored as a Worker secret.

Do not deploy against an existing production database or publish credentials. This repository is a sanitized portfolio edition: production configuration, deployment artifacts, private data, original centre artwork and private backups are intentionally excluded. It does not grant access to the operational app.

## Project status

Implemented and tested as a working community pilot. The public portfolio edition uses an original placeholder logo and generic labels. It is intended for technical review, not as a shared production instance.
