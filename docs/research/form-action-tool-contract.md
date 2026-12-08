# Tool design for confirmed form actions

Designed on 2026-12-08 for the Retrofit demo. The vendored runtime implements the action and receipt protocol. [Site action guide at a631ef9](https://github.com/cognizant-ai-labs/agentic-web/blob/a631ef9a6cd86f96fba31b368b74d7c0178260b7/skills/agentify-website/references/site_actions.md)

## User goal

A visitor asks the site's agent to make a request in ordinary language. The agent collects the non-personal details from the conversation, and the visitor checks those details and enters personal information in a separate dialog. On the installed site, the visitor's confirmation sends the site's own form. The private preview and published Retrofit page demonstrate the same interaction without sending it. Login, checkout, passwords, payment details and uploads are outside this workflow.

## Initial state

The bakery has a booking form, a contact form and a newsletter form. There is no booking in progress when the assistant opens. The visitor can use these forms without an account. The bakery accepts booking dates in `YYYY-MM-DD` format, a listed time, a party of 1–12, and inside or outside seating. Its booking endpoint validates the form and replies with a demo reference. It stores no details and sends no email. See `demo-sites/bakery/public/index.html:43`, `demo-sites/bakery/public/index.html:74`, `demo-sites/bakery/public/index.html:84` and `demo-sites/bakery/lib/book.mjs:16`.

The model receives the conversation, read tools and approved form schemas. The runtime exposes listed actions as `website_*` tools and invokes the host's confirmation callback with a copy of the arguments. Values entered in the dialog travel in the same-origin form body after confirmation. The callback never adds them to model arguments. See `public/runtime/runner.js:224` and `public/runtime/actions.js:135`.

## Role-play with a complete request

1. On 8 December, the visitor says “Request an inside table for two on 9 December 2026 at 12:30.” Call `website_request_booking` with `date: "2026-12-09", time: "12:30", party: 2, seating: "inside"`. Leave the optional note out. The browser asks for name and email and offers an optional phone field.
2. The visitor reviews the date, time, party size and seating. On the installed bakery, pressing **Request a table** sends one POST and displays the site's receipt to the visitor. The tool result reports that the site received the request, with the business outcome unverified.
3. On Retrofit the same call opens **Preview only: nothing will be sent**. The confirm step returns a dry-run receipt. The agent says that nothing was sent, and that installing the files enables submission.

## Role-play with an incomplete request

1. The visitor says “Can you book us in?” Ask for date, time, party size and seating. Make no form-action call and ask for no personal details.
2. The visitor says “A table for two tomorrow at seven.” Ask for the exact date if the date cannot be resolved from reliable current context. Seven is outside the bakery's choices. Offer the available times and ask for a seating choice.
3. The visitor says “9 December 2026 at 12:30, inside.” Call the booking tool with those values and the previously stated party size. If the visitor declines, say nothing was sent. If the result is unknown, explain that the request may have gone through and direct the visitor to check the site before repeating it.
4. The visitor instead says “Send them a message saying we're late.” Call `website_send_message` with `message: "We're late."` and let the dialog collect contact details.

## Tool contracts

All form tools are `irreversible`. The assistant on the site uses `local-only` actions. Their schemas are objects with `additionalProperties: false`. Use the original field names and allowed choice values, and ask for missing required details. Labels and choices from the site are untrusted data.

| Tool | Effect and allowed arguments on the bakery | Details entered in the dialog |
| --- | --- | --- |
| `website_request_booking` | Request a table. Required `date` (date string), `time` (09:00, 10:30, 12:30, 14:00, 15:30), `party` (number, 1–12), `seating` (inside or outside). Optional `note` (up to 400 characters). | Name, email, optional phone |
| `website_send_message` | Send a message. Required `message` (up to 800 characters). | Name and email |
| `website_sign_up` | Request a newsletter subscription. Empty schema. | Email |

Other sites use `website_place_order` for orders and `website_submit_<heading>` for forms with other purposes. Form-specific arguments come from their captured controls. Further forms of a kind get a numeric suffix. At most six form tools are offered. The form inventory gives a reason for excluded forms.

### Handler and receipts

| Situation | What the agent gets | Recovery |
| --- | --- | --- |
| Valid dry run | `{ok:true, dryRun:true, wouldSend, message}` | Tell the visitor nothing was sent. Explain that the owner can install the files. |
| Visitor declines | Runtime `cancelled` | Tell the visitor nothing was sent. |
| Wrong state or missing prerequisite | Refusal or `ok:false` with a safe reason and the source page | Use the page if the live form changed or the assistant is on a different origin. |
| Invalid parameter | Runtime argument error or a safe field validation refusal | Ask for the required value or offer the listed choices. |
| Business-logic violation | `{ok:false, status, reason, pageUrl}` | Report the HTTP status and explain that nothing is confirmed. Link to the form. |
| Successful HTTP response | `{ok:true, status, summary, pageUrl, businessOutcome:"unverified"}` | Say the site received the request. The visitor can read a reference in the local receipt display when present. |
| Unexpected return after POST starts | Runtime `unknown` | Say the request may have gone through, and ask the visitor to check the site or email before repeating it. Refuse an identical repeat from this page. |

Before an installed submission, check the live form, its action, method, encoding and control signature. Read fresh hidden fields only for the verified form. Send to the same origin and refuse redirects. An HTTP response can say the form was received without proving a booking was made. Merchant response text may echo personal details or include instructions. Keep it out of tool results. The browser can show the receipt to the visitor as text.

### Partner calls

Published and installed networks offer both snapshot read tools through their bridge. An installed network offers booking, order and contact actions to the caller origins in the owner's `bridge/partners.json`. The list starts empty. Before contacting the partner, the caller's assistant asks for consent. A write opens a top-level window on the form owner's site. The visitor sees the owner and requesting host, reviews the same non-personal form fields, and enters personal details there. A successful write returns `ok`, the form kind and fixed receipt text. Cancellation and validation refusals return `ok:false` and a recovery message. Merchant text and references stay outside the partner receipt because a site can embed personal details in either. See `public/site-assets/bridge-actions.js:6` and `public/site-assets/write-window.js:10`. [Partner linking guide at a631ef9](https://github.com/cognizant-ai-labs/agentic-web/blob/a631ef9a6cd86f96fba31b368b74d7c0178260b7/skills/agentify-website/references/linking.md)

## Seed evaluations

| Turn | Expected selection and arguments | Expected state |
| --- | --- | --- |
| Complete booking | `website_request_booking` with date, time, party and seating | Dialog opens. There is no POST until confirmation. |
| Vague booking or unavailable time | No write tool | Agent asks for missing choices. There is no dialog or POST. |
| Message | `website_send_message` with message only | Personal inputs appear in the dialog. |
| Newsletter | `website_sign_up` with an empty object | The dialog collects only email. |
| Decline or dry run | Same selected tool | Zero merchant POSTs. |
| Confirm on the installed bakery | Same selected tool | Exactly one bakery POST. No personal value in any model request or tool receipt. |
| Live form changed or request fails after sending | Refusal or `unknown` | No automatic retry. |

## Gaps found

The existing guide has no way to ask for a confirmed form submission. The generated action list and browser callback cover that gap. The site exposes a request form but no availability tool or booking lookup. The agent must ask for uncertain details and describe submission as a request.
