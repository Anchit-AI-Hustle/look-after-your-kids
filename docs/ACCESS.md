# Who can see what

| Person | Reaches | Does not reach |
| --- | --- | --- |
| Guardian | Everything about their own children, except the two items below | Any other family |
| Caregiver | Emergencies, trips and care routines of the child they were added to, until their end date | Reports, permissions, history. Position only if a guardian allowed it |
| Child | Their own home page, SOS, trips, reports, check-ins | Settings, other children |
| Teacher | Children enrolled at their verified school | Safeguarding cases |
| Transport staff | Children on the school's bus routes | Everyone else at the school |
| Safeguarding lead | Reports sent to their school | Reports kept within a family. Reports about a child they are guardian or caregiver of |
| School admin | Students, staff, transport, emergencies shared with the school | Safeguarding cases, unless they also hold that role |
| Service administrator | Totals, school approvals, notices, modules, their own log | Any person's record |

A guardian does not see a report the child sent **only to school**, or a check-in the child chose not to share. On the child's own phone a school-only report opens only with the code shown when it was sent.

Someone without access gets the same "not found" answer as for something that does not exist.

# What is switched off

These three settings are in `app/wrangler.jsonc`. Each needs the owner's approval and a legal check first.

| Setting | What turning it on does |
| --- | --- |
| `LIVE_LOCATION` | Children's phones may send position during a trip or SOS, if a guardian consented. Kept 7 days. The child's phone always shows that it is on |
| `EVIDENCE_UPLOADS` | Pictures and files can be added to reports. Stored encrypted |
| `VISION_EVENTS` | A verified school's authorised cameras may send events, never pictures |
| `PHONE_ALERTS` | Urgent news rings on a phone when the app is closed, if that person turned it on there. The message is empty. Google, Apple, Mozilla or Microsoft carries it |
| `PLACE_SEARCH` | A guardian can find a safe zone by name. The words typed go to OpenStreetMap's free search, without the person's name or address. Limit: one search a second for the whole service |
| `ROOM_MONITOR` | A guardian or caregiver can leave a spare phone near a small child. The page measures sound, and movement if chosen, on that phone. Only "loud sound" or "movement" is sent. No other page can use a microphone or camera |

SMS, calls and email are not built.
