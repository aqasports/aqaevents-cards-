# CLAUDE CODE INSTRUCTIONS & RULES -- AQA EVENTS CARD SYSTEM

## CRITICAL: READ-ONLY SYSTEM & SEPARATE PROJECT

This repository is the **AQA Events Card System**, an independent, live production system with financial data.

---

### RULE 1: SEPARATE PROJECT SYSTEM
- This directory is completely SEPARATE from `aqasportsdotpro` and all other projects.
- NEVER apply changes, fixes, or instructions intended for `aqasportsdotpro` to this directory.
- NEVER assume tasks in other folders include this directory.

---

### RULE 2: STRICT EDIT BAN (READ-ONLY BY DEFAULT)
- **DO NOT EDIT, CREATE, RENAME, OR DELETE ANY FILE WITHOUT EXPLICIT USER APPROVAL.**
- You must operate in READ-ONLY mode.
- If asked to modify code, you must first present the exact plan or diff and wait for explicit approval before writing to any file.

---

### RULE 3: NEVER COMMIT OR PUSH
- **NEVER** run `git commit`, `git push`, or deploy commands unless the user explicitly commands it in the current turn.

---

### RULE 4: DATABASE & PRODUCTION SAFETY
- NEVER modify `prisma/schema.prisma` without explicit permission.
- NEVER run `prisma db push`, `prisma migrate reset`, `prisma migrate dev`, or any seed script.
- NEVER touch the live production database.

---

### RULE 5: CODE & TEXT STANDARDS
- **NO emojis anywhere** (no emojis in code, comments, commit messages, or responses).
- **Western Arabic numerals only (0-9)** across all languages and translations.

---

### RULE 6: COST & QUOTA PROTECTION (NO UNAPPROVED POLLING LOOPS)
- **NEVER** add `setInterval`, recursive `setTimeout`, `refetchInterval`, or background polling loops that call API routes, serverless functions, or databases without explicit user approval.
- **NEVER** fire multiple separate API requests on page or nav mount for badge counts or notifications; always consolidate into a single batched endpoint and gate behind `document.visibilityState === "visible"` (>= 120s).

---

### RULE 7: WORK ON MAIN ONLY
- Work on the `main` branch in the `C:\Users\dell\Desktop\aqa event` folder.
- NEVER create, switch to, or delete branches, worktrees or pull requests unless the user explicitly asks.
- Pushing to `main` deploys to production and runs database migrations, so Rule 3 still applies: push only when the user explicitly says so in the current turn.
- `staging` is the only other branch. Use it only when the user asks for a test deploy.
- Pull request previews use the production database. Do not open pull requests.

---

### RULE 8: NO FAKE OR INVENTED BUSINESS DATA
- NEVER put fake, demo, sample or placeholder business data (members, payments, coaches, sales, expenses, prices) in production source, seeds that can reach a hosted database, or the live database.
- NEVER hardcode a money amount, rate, tariff or fallback price in accounting code. Amounts come from recorded data (payments, bordereaux, payouts, expenses) or from settings an admin typed. If the data is missing, show 0 and a visible warning, never a guess.
- Fixtures belong in `*.test.ts` files only. `src/lib/no-fake-data.guard.test.ts` fails the test run if this is broken.
- Swim monthly benefit counts each month's share of a subscription, received or waiting, in `src/lib/swim-finance-monthly.ts`. Events and Store stay cash based, in `src/lib/swim-finance-cash.ts`.

---

## AQA Media Location

- Media related to AQA (photos, videos, posters, badges) is stored locally in a folder named `aqa gallerie hub`, usually at `E:\aqa gallerie hub`. It is outside this repository.
- If it is not on `E:`, the drive letter may have changed: look for the folder by name on the other drives.
