---
id: apply-pack
title: Apply pack
description: Write a cover letter and answers to common application questions for one job, then apply on the company's own site.
sidebar_position: 21
---

## What it is

The **Apply pack** tab on a job page gathers everything you need to apply on the company's own careers site:

- a cover letter written for this job from your profile,
- a short intro (two or three sentences) for "Tell us about yourself" boxes,
- answers to questions forms usually ask (why this company, why this role, relevant experience, availability),
- your tailored CV PDF, if one was generated,
- a button that opens the application page (the job's application link, or the posting if there is none).

Each answer has a **Copy** button. The pack is also saved as a note titled "Apply pack" on the job, and is replaced when you press **Rewrite**.

## What it does not do

It never submits anything. You open the form, paste, attach the CV and press Submit yourself. Facts the AI cannot know (salary expectation, notice period, right to work, exact dates) are listed under **Fill these in yourself**.

LinkedIn Easy Apply is out of scope: LinkedIn bans automated applications. Find jobs anywhere, but apply on the employer's site.

## Requirements

- The job needs a description (Documents tab).
- An AI model must be configured. The pack uses the same model as CV tailoring.

## API

`POST /api/apply-pack/:jobId` returns the pack as JSON.
