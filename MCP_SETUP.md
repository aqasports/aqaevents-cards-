# AQA ERP for AI apps (MCP)

Lets Claude Code and Antigravity read the ERP and propose changes. Address: `https://YOUR-ERP-DOMAIN/api/mcp`

AI apps can never approve, delete or change records themselves. Every change waits on **Admin > AI Proposals** for a super admin.

## 1. Make one key per app

Run this once for each app. It prints a key and its hash.

```powershell
node -e "const c=require('crypto'),k=c.randomBytes(32).toString('base64url');console.log('KEY  '+k);console.log('HASH '+c.createHash('sha256').update(k).digest('hex'))"
```

The key is a password to the business records. Keep it in a password manager. Never put it in this repository, in a chat or in an email.

## 2. Give the hashes to the ERP

In Netlify, under **Project configuration > Environment variables**, add `MCP_KEY_HASHES`, scoped to production:

```
claude-code:HASH_1,antigravity:HASH_2
```

Netlify applies it on the next deploy.

## 3. Turn it on

In the ERP, as super admin: **Settings**, then switch on `mcp_enabled`. It is off by default. Turning it off stops every AI app at once, with no deploy.

## 4. Connect the apps

**Claude Code.** Save the key as a Windows user variable named `AQA_ERP_KEY` (Start > "Edit environment variables for your account"), open a new terminal, then:

```powershell
claude mcp add --scope user --transport http aqa-erp https://YOUR-ERP-DOMAIN/api/mcp --header 'Authorization: Bearer ${AQA_ERP_KEY}'
```

Check it with `claude mcp list`.

**Antigravity.** Open the MCP settings, choose to edit the raw config, and add this inside `mcpServers`:

```json
"aqa-erp": {
  "serverUrl": "https://YOUR-ERP-DOMAIN/api/mcp",
  "headers": { "Authorization": "Bearer THE_ANTIGRAVITY_KEY" }
}
```

Then ask: "Use aqa-erp. Read the guide, then tell me this month's result by department."

## What apps can do

| Tool | Use |
| --- | --- |
| `erp_guide` | How AQA works, money rules, readable tables and fields |
| `erp_query` | List, count, group or add up rows of one table |
| `find_person`, `open_person` | Find a person, open one full record (both logged) |
| `swim_groups` | True group sizes and free places |
| `finance_report` | Same result as the finance page |
| `swim_balances` | What swimmers paid and owe |
| `list_proposals` | Proposed changes and decisions |
| `honor_nominations` | Coaches' nominations for swimmer of the month and year |
| `list_actions` | Every swimming change an app can propose, and its exact fields |
| `propose_change` | Queue one swimming action on up to 30 records, for one approval |
| `propose_credits`, `propose_client_segment`, `propose_lead_status`, `propose_group_move` | Queue a change for approval |

Lists show names only. Phone, email and notes appear only in `open_person`. Passwords, card and sign-in tokens, private chats, birth dates and body measurements cannot be read.

Swimming changes cover groups, coaches, swimmers, subscriptions, inscription requests, absences, replacements, calls, perks, badges, children's assessments, apnea, cards and news. The ERP words each change from the records, so the approver can trust the text. On approval each change goes through the same route as its admin page. A change whose record moved on since is refused. If a list is long, keep the page open until it finishes.

Not possible: payments and other money records, deleting, app access and passwords, chat messages, settings.

Approving a group move can change the swimmer's formula and price, as on the group page.

What an app reads is sent to its AI provider (Anthropic or Google).

## If a key leaks

1. Turn off `mcp_enabled` in Settings.
2. Make a new key, replace its hash in Netlify and deploy.
3. Turn `mcp_enabled` back on.

Lookups and proposals are in the audit log as `MCP_FIND_PERSON`, `MCP_OPEN_PERSON` and `MCP_PROPOSE`, with the name of the app.

## Adding a field or a change

- Readable fields: `src/lib/mcp/tables.ts`. A new database column stays hidden until it is listed there.
- A new swimming change: its input, checks and wording in `src/lib/mcp/swim-actions.ts`, and the route it calls in `src/app/api/admin/ai/queue/[id]/approve/swim-runners.ts`. TypeScript refuses one without the other.
- Any other kind of change: a `propose_` tool in `src/lib/mcp`, and its execution in `src/app/api/admin/ai/queue/[id]/approve/route.ts`.
