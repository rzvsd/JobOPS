---
id: auto-apply
title: Auto-apply
description: Let JobOps submit company application forms by itself, and see what it applied to and what needs you.
sidebar_position: 22
---

## What it is

After jobs are scored and their CVs tailored, JobOps can submit the company's own application form for you. The **Applications** page then shows two lists:

- **Applied by bot**: jobs it submitted, with the date, the answers it gave and a screenshot of the confirmation.
- **Needs you**: jobs with a tailored CV that it could not apply to, with the reason and a button that opens the form.

## Why it exists

Filling the same form fields for every job is the slowest part of a job search. Company forms on Greenhouse, Lever, Ashby and Workable are public and similar enough to fill reliably, so the bot takes those and leaves the rest to you.

## How to use it

1. Open **Settings → Search → Auto-apply**.
2. Fill in **Your facts** (phone, salary expectation, notice period, right to work, relocation and so on). Forms ask things a CV does not say, and the bot answers them only from these facts and your resume.
3. Tick **Let the bot submit applications by itself**, choose the daily cap and the minimum match score, and save.
4. Turn on the daily run in **Settings → Search → Countries & daily run**. The bot applies after each daily run, or when you press **Apply now** on the Applications page.

**Test fill** on a job in "Needs you" fills the form and takes a screenshot without submitting, so you can check what the bot would send.

### What it does and does not do

- Applies only on the company's form at Greenhouse, Lever, Ashby and Workable. It never uses LinkedIn Easy Apply.
- When a job only has a job-board or careers-page link, it reads that page to find the company's form behind it (an Apply link, a redirect or an embedded Greenhouse board) and applies there. It does this only when the page leads to exactly one form, and it never reads LinkedIn, Indeed or Glassdoor pages.
- Uploads the CV tailored for that job and, where the form has a place for it, a cover letter.
- Never guesses. A required question that your facts and resume do not answer sends the job to "Needs you", naming the question. Add the fact and the next jobs with that question go through.
- Never solves a CAPTCHA, creates an account, logs in or enters an email verification code. Those jobs go to "Needs you".
- Ticks only the privacy or data-processing consent a form requires. Optional boxes such as newsletters stay unticked. Optional diversity questions get "decline to answer" where offered, otherwise they are skipped.
- Tries each job once, never applies twice to the same role at the same company, and stops at the daily cap.
- If Submit was pressed but the site showed no confirmation, the job is listed under "Needs you" as unconfirmed so you can check your email before applying again.

### External data

The bot's browser sends the company's application site what the form asks for: your name, email, phone, the tailored CV and your answers. The AI provider you configured receives the form's questions, your facts, a trimmed resume profile and the job description to write the answers.

## Common problems

### Everything lands in "Needs you"

Many company forms show a CAPTCHA, and jobs whose only link is LinkedIn or Indeed have no link the bot may follow to the company's form. Both are listed for you with the reason.

### "The form asks something your facts sheet does not cover"

Add the answer under **Your facts** (the free-text box takes anything, one fact per line).

## Related pages

- [Apply pack](/docs/next/features/apply-pack)
- [Settings](/docs/next/features/settings)
