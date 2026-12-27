# Learn GitHub by improving BayMax

Use this sequence on any project. For this exercise, improve the text explaining that a queued SOS is waiting for a human reply. Use fictional data for every screenshot. Keep keys, phone numbers and medical records out of GitHub.

## Five-minute tour of the first merged change

1. Open [BayMax pull request #1](https://github.com/BhargavaKandala/BayMax-V0.1/pull/1). Find the source branch `automation/baymax-checks` and the destination `main`. The **Merged** label tells you where this change ended up.
2. Choose [Files changed](https://github.com/BhargavaKandala/BayMax-V0.1/pull/1/files). Find the two automatic triggers in `checks.yml`. One runs when someone proposes a change. The other runs after the change lands on `main`. The third, `workflow_dispatch`, lets a maintainer start a run manually.
3. Compare the [pull request run](https://github.com/BhargavaKandala/BayMax-V0.1/actions/runs/51942801223) with the [main branch run](https://github.com/BhargavaKandala/BayMax-V0.1/actions/runs/52041919817). Open **verify** in each. Locate the command that tests the API and the command that checks the mobile app.
4. Explain one thing the green checks demonstrate and one thing they leave open. For example, the checks exercise a synthetic phone sign-in. A separate test still needs a real device and an authorized number.

## Day 1 · Find and plan the change

**1. [Code](https://github.com/BhargavaKandala/BayMax-V0.1)** — Open `mobile/src/Help.tsx`, search for `sosWaiting`, then open `mobile/src/i18n/en-IN.json`. Use **History** to see how the wording evolved. Click a commit to read its diff. Try **Blame** to see the most recent change to one line.

**2. [Issues](https://github.com/BhargavaKandala/BayMax-V0.1/issues)** — Click **New issue** and use the feature template. Give it the title “Explain when a contact has seen SOS”. Describe the person, what they did and what was unclear. Add two acceptance checks. Queued requests must not promise a response. Only the contact’s explicit action can change the label to seen. Copy the issue number.

**3. [Projects](https://github.com/BhargavaKandala/BayMax-V0.1/projects)** — Open or create a board and add the issue by its URL. Start with **Todo**, **In progress**, **In review** and **Done**. Set the sprint or iteration if configured. Move this issue to **In progress** when you start coding. A table is useful for sorting by priority. A board is useful for discussing what is blocked. [Projects guide](https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects)

## Day 2 · Make and review one change

Create a small branch in your local clone. Keep your own working changes before switching branches.

```powershell
git status
git switch main
git pull --ff-only
git switch -c improve/sos-waiting-copy
```

Edit the text in all six dictionaries. Update any tests tied to exact words. Run the checks below, inspect the patch and stage only your changes.

```powershell
Set-Location mobile
npm ci
npm run typecheck
npm test
Set-Location ..
git diff
git add mobile/src/i18n mobile/tests
git diff --cached
git commit -m "Clarify when an SOS request has been seen"
git push -u origin improve/sos-waiting-copy
```

**4. [Agents](https://github.com/BhargavaKandala/BayMax-V0.1/agents)** — If your account offers Copilot coding agents, give one a small task with boundaries. Try “Read Help.tsx and the SOS endpoint. Suggest a regression test proving that a device receipt cannot mark a request seen. Use synthetic data and leave provider settings unchanged.” Review its plan or patch and run the tests yourself. Check the account’s usage limits before starting a session. [Agent guide](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)

**5. [Pull requests](https://github.com/BhargavaKandala/BayMax-V0.1/pulls)** — Select **New pull request**. Compare your branch against `main`. In the description write `Closes #N` using your real issue number. Describe what changed and how you tested it. Open **Files changed**, leave a line comment on any ambiguity and resolve it with a new commit. Use a draft until the work is ready. Merge only after review and passing checks. [Pull request guide](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests)

**6. [Actions](https://github.com/BhargavaKandala/BayMax-V0.1/actions)** — Open the run for the same commit. Expand the first failing step and reproduce that command locally. Push a fix to the same branch. A new run should reference the new commit. A green automated run still needs a device check for real push delivery. [Actions quickstart](https://docs.github.com/en/actions/writing-workflows/quickstart)

## Day 3 · Document and maintain

**7. [Wiki](https://github.com/BhargavaKandala/BayMax-V0.1/wiki)** — Record the workflow, a known limitation and how you tested it. Open **Page history** to compare revisions. Update the source copy under `docs/wiki` so future contributors can review the same change.

**8. [Security and quality](https://github.com/BhargavaKandala/BayMax-V0.1/security)** — Inspect available dependency, code and secret alerts. For a dependency issue, find the affected version and test the smallest update on a branch. If a secret was exposed, revoke it at the provider and report privately. Never paste its value in an issue. [Security guide](https://docs.github.com/en/code-security/getting-started/quickstart-for-securing-your-repository)

**9. [Insights](https://github.com/BhargavaKandala/BayMax-V0.1/pulse)** — Open **Pulse** after a sprint. Compare opened and closed issues, merged requests and outstanding reviews. Use **Traffic** if available to understand repository visits and clones. These metrics describe repository activity. App reliability needs device evidence.

**10. [Settings](https://github.com/BhargavaKandala/BayMax-V0.1/settings)** — Find the default branch, Wiki switch, collaborator roles and rulesets. Read the current settings first. Once checks are stable, consider requiring them on the default branch. Check that a solo maintainer can still merge. Store deployment secrets only in authorized secret storage. This exercise needs no settings changes.

## Finish the exercise

Confirm the merged commit appears on `main`, the issue closed and the card is done. Write down one thing you learned and one test you would add next time. Reuse the [issue template](https://github.com/BhargavaKandala/BayMax-V0.1/tree/main/.github/ISSUE_TEMPLATE) and [review checklist](https://github.com/BhargavaKandala/BayMax-V0.1/blob/main/.github/pull_request_template.md) on future projects.
