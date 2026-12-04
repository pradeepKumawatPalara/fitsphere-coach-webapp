# Manual tests · Admin gym onboarding (CW-D-52)

Written for the person who signs this feature off. It stays "awaiting your test" until every step below passes and you tell Claude so (release sign-off is a business decision on recorded evidence, GOV-016). The rules are in `docs/adr/CW-ADR-052-admin-gym-onboarding.md`; the criteria are F-12 (AC-ADM-01 to AC-ADM-25) in `docs/ACCEPTANCE_CRITERIA.md`.

Emails are not sent (CLAUDE.md rule 10): every invitation shows a link. Copy it and open it in a **private window** to act as the invited person.

## 0. Before you start

| Step | What to do |
|---|---|
| 1 | In `api/`: `npm run migrate` (adds migration 0031). Optional: `npm run seed` for a gym with clients. |
| 2 | In `api/`: `npm run dev`. In the project folder: `npm run dev`, open http://localhost:5173. |
| 3 | **Make the admin account.** Sign up with the admin's email, confirm it and finish "One more step". You land on "Waiting for an invitation". Then, in the Supabase SQL editor, run `insert into coach.platform_admins (email) values (lower('<admin email>'));` and refresh. Do not write the admin email in any file in the repo. |
| 4 | Have three spare email addresses for a head coach, a coach and a replacement head coach. |
| 5 | Browser at 100% zoom, light mode. |

## 1. Admin sign-in and access (AC-ADM-17, 18, 20)

| # | Step | Expected |
|---|---|---|
| 1.1 | After step 0.3, refresh | You are on **Gyms**. The sidebar shows FitSphere ADMIN, "Appbay Technology · FitSphere admin", only **Gyms**, and your profile at the bottom. |
| 1.2 | Type `/dashboard`, `/clients` and `/coaches` in the address bar | Each one takes you back to Gyms. |
| 1.3 | Profile menu → **Edit name**, save a name | The sidebar shows the new name. |
| 1.4 | Profile menu → Theme → **Dark**, then **Light** | The page changes at once, and the choice is still there after a refresh. |
| 1.5 | Profile menu → **Log out**, sign in again | You land on Gyms. |
| 1.6 | Sign in as a head coach (seed) and open `/gyms` | You are sent to the Dashboard. |
| 1.7 | In SQL set `revoked_at = now()` on the admin row, refresh as the admin | You are no longer on Gyms ("Waiting for an invitation"). Set it back to `null`. |

## 2. Onboard a gym (AC-ADM-01 to 04, 09)

| # | Step | Expected |
|---|---|---|
| 2.1 | **Onboard gym**, then **Save and invite** with nothing filled | Each required field says what is missing: gym name, phone, area, city, PIN code, state, first name, last name, email. |
| 2.2 | Type PIN `12345`, GSTIN `abc`, phone `12` | Clear messages for each; nothing is saved. |
| 2.3 | Fill a real gym (time zone shows Asia/Kolkata) and a head coach with spare email 1, then **Save and invite** | "Gym saved", "Share this link with …", a link with **Copy link**, and a note that the gym shows "Invite pending". |
| 2.4 | Close the dialog | The gym is in the table: status **Invite pending**, "Invited · sent today · email". Tiles: Gyms +1, Need a head coach +1. |
| 2.5 | Onboard a second gym with the **same name** | When you leave the name field, a warning says another gym has this name. Saving still works. |
| 2.6 | Onboard a gym and choose **Save gym only** | A toast says "… saved. No head coach yet." The status is **No head coach**. |
| 2.7 | Open the link from 2.3 in a private window, sign up with spare email 1, confirm and finish | The welcome page joins at once: "You joined … as head coach". The Dashboard shows "You're the head coach". |
| 2.8 | Back as the admin, refresh | That gym is **Active** with the head coach's name. |

## 3. One gym per person and invite rules (AC-ADM-05 to 08, 10 to 13)

| # | Step | Expected |
|---|---|---|
| 3.1 | On the "No head coach" gym from 2.6, ⋯ → **Invite head coach** with spare email 1 (already in a gym) | Refused: "This person already belongs to a gym…". |
| 3.2 | Invite a head coach with spare email 2, then try a second head coach invite on the same gym | The second one is refused: "already has a pending head coach invitation". |
| 3.3 | Try to invite the admin's own email anywhere | Refused: "belongs to a FitSphere admin". |
| 3.4 | Open the link from 3.2 signed in as a **different** account | "This invitation is not valid…"; nothing is joined. |
| 3.5 | ⋯ → **Resend invite (new link)** | A new link. The old link now says not valid. |
| 3.6 | ⋯ → **Cancel invite**, confirm | The link stops working; the gym shows **No head coach**. |
| 3.7 | On an Active gym, ⋯ → **Invite coach** with spare email 3 and accept it | They join as a coach; the gym's Coaches count goes up. |
| 3.8 | Expired invite: in SQL set an invitation's `expires_at` to yesterday and refresh | Status **Invite expired**; the link says expired; Resend gives a working one. |

## 4. Gym summary and head coach changes (AC-ADM-14 to 16, 19, 21)

| # | Step | Expected |
|---|---|---|
| 4.1 | Click an Active gym's name | The list folds into a narrow column on the left; the filters hide; the summary shows the gym details, the head coach card and the coaches, each with a **client count only**. No client names anywhere. |
| 4.2 | Refresh | The same gym stays open (it is in the address). |
| 4.3 | Click the expand button at the top of the folded list | Back to the full table with the filters. |
| 4.4 | **Promote a coach**, pick a coach | The dialog says the current head coach becomes a coach and keeps their N clients. Confirm: the coach is now head coach. |
| 4.5 | **Replace head coach**, invite a new person | The table row shows "Replacement invited: …". The current head coach still runs the gym. Accept the link as that person: they become head coach, and the old one is a coach with their clients. |
| 4.6 | More (⋯) → **Remove a coach from gym** | Coaches with clients are greyed ("move them first"). Remove one with 0 clients: they leave the gym and can now be invited to another gym. |
| 4.7 | As a head coach, hand over the head coach role from the Coaches page | It works without the admin. |
| 4.8 | **Edit gym details**, change the phone and add a GSTIN | Saved; the summary shows the new values. |

## 5. Gym list and filters (AC-ADM-24)

| # | Step | Expected |
|---|---|---|
| 5.1 | Search a city, a head coach name and an email | The list narrows after you stop typing. |
| 5.2 | STATUS → each value | Only gyms in that status. The counts in the dropdown match the tiles. |
| 5.3 | ONBOARDED → Last 7 days; SORT BY → Most clients, Gym name A–Z | The list follows. **Clear filters** resets all of them. |
| 5.4 | With more than 25 gyms | **Show more** loads the next 25. |
| 5.5 | Gyms made before this change (seed) | Listed. Their address is "Not added" until edited. |

## 6. Self-serve removed (AC-ADM-23)

| # | Step | Expected |
|---|---|---|
| 6.1 | Open `/signup` signed out | No Head coach / Coach cards and no gym name. A note says to use the email the invitation was sent to. |
| 6.2 | Sign up a new email with no invitation | After confirming: "Waiting for an invitation" with **Log out**. There is no way to name a team. |

## 7. Audit, screens and accessibility (AC-ADM-22, 25)

| # | Step | Expected |
|---|---|---|
| 7.1 | In SQL, read `coach.audit_log` for a gym you changed | One row per admin action (admin.gym.create, admin.gym.update, admin.head_coach.promote, admin.coach.remove…), with no phone, email or names in the details. |
| 7.2 | Use the Gyms page with the keyboard only (Tab, Enter, Esc) | Every button, menu and dialog can be reached and closed; focus is visible. |
| 7.3 | Check at about 768, 1024, 1280 and 1440 px | Same layout at every width; the table scrolls inside its card when narrow. |

## Result

| Section | Pass / fail | Tested by | Date | Notes |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |
| 4 | | | | |
| 5 | | | | |
| 6 | | | | |
| 7 | | | | |
