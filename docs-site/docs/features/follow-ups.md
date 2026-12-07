---
id: follow-ups
title: Follow-ups
description: Draft follow-up emails for applications that got no reply, and send them yourself from Gmail.
sidebar_position: 20
---

## What it is

The **Follow-ups** page lists applications that are still at **Applied**, were applied to at least 7 days ago, and have had no reply. For each one, JobOps can write a short follow-up email with your configured AI model.

## Why it exists

A polite follow-up about a week after applying often gets a stalled application looked at. This page shows which applications need one and drafts the email, so following up takes a minute.

## How to use it

1. Open **Follow-ups** in the navigation.
2. Select **Write follow-up** on a job. The draft is written in the job description's language (Romanian or English).
3. Edit the recipient, subject and text if needed. When the listing has a contact email, it is filled in for you.
4. Select **Open in Gmail**. Gmail opens a new email with the text filled in. Check it and press **Send** in Gmail.
5. Back in JobOps, select **I sent it**. The job leaves the list.

Defaults and constraints:

- JobOps never sends email itself. The draft is only passed to Gmail's compose window.
- A job is listed when its status is `applied`, `appliedAt` is 7 or more days ago, it has no outcome, no email linked to it in post-application tracking, and no completed follow-up yet.
- **I sent it** saves a completed `follow_up` task on the job. The API also accepts `GET /api/follow-ups?afterDays=N` for another threshold.
- The draft uses the tailoring model and sends the job title, company, description (first 4,000 characters), your name and headline to it.

## Common problems

### A job I applied to is missing

- Check that its status is still **Applied**, and that no reply email is linked to it in the Tracking Inbox.
- Jobs applied to fewer than 7 days ago are not listed yet.

### Writing the email fails

- Check that an AI provider and model are configured in **Settings**.

## Related pages

- [Post-application tracking](/docs/next/features/post-application-tracking)
- [Ghostwriter](/docs/next/features/ghostwriter)
