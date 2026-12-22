---
name: new-request
description: Create a request in the Kovalenko Creatives portal, either a brand new project or a change to an existing client project. Use when the owner says to add, log or create a request or project for a client.
---

Turn what the owner said into one request per separate piece of work, and send it with `tools/new-request.mjs`.

1. Run `node tools/new-request.mjs projects` to see the existing projects and their ids.
2. Decide which it is. Work on something listed there is a `change`. Anything else is `new`. If it could be two different projects, ask.
3. Write the details in plain words: what is wanted, then any dates, times, places and exact wording. Include only what the owner said, and end with a short "Still to confirm" list of what is missing. Leave out private details about people.
4. Send it. Pass the details on standard input so quotes and new lines survive:

   ```sh
   node tools/new-request.mjs change --project npl-socal --details - <<'EOF'
   ...
   EOF
   ```

   For a new project: `new --org "Name" --kind website|church-website|ministry-platform|app-or-integration|other --details -`, with `--name`, `--email`, `--timeline` and `--budget` only if the owner gave them.
5. Tell the owner what was created, and that it is waiting in the portal for their approval. Clients can't see a change until then.

If Node can't reach the portal from behind a proxy, run it with `NODE_USE_ENV_PROXY=1`. If the key is not set up yet, point to "From Claude Code" in `README.md`. Never ask for the key in the chat.
