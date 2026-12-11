# Real WhatsApp for Zariya (Meta WhatsApp Cloud API, free test number)

Zariya uses **one WhatsApp number for every business**. Owners and staff link their own phone to their
business once (`LINK 123456`); after that, the sender's number decides which business a message belongs to.
Until this setup is done, everything runs in the in-app simulator (WhatsApp page), using the same bot code.

## What you get for free

* A Meta **test number**. It can message up to **5 verified recipient numbers** (add the team's own phones).
* Free-form replies inside the **24-hour window** after a person messages the number. Outside it, only
  approved templates can be sent (the test number has `hello_world`). Zariya stores such a message as
  "not delivered" with the reason. It never retries silently.
* Moving to a real Pakistani business number later changes only the secret below, not the code.

## Steps (about 20 minutes)

1. **Meta developer app.** Go to developers.facebook.com, open My Apps, then Create app. Choose *Business* (or
   "Other", then "Business"), then add the **WhatsApp** product. Meta creates a test WhatsApp Business Account and a test number.
2. **Recipients.** Under WhatsApp, then API Setup, add up to 5 phone numbers in the "To" list and verify each with
   the code Meta sends. Use the owner's and munshi's own phones. **Never use customers' numbers.**
3. **Permanent token.** The token on API Setup expires in 24 hours. For a lasting one, go to Business Settings, then
   Users, then System users. Add a system user, *Add assets* (the app, full control), then *Generate token* with
   `whatsapp_business_messaging` and `whatsapp_business_management`.
4. **Fill the secret.** Terraform creates the secret `unseen/platform/whatsapp` and seeds a random `verify_token`.
   Put the rest in with the console or the CLI. Read the current value first, because `put-secret-value` replaces the whole value:

   ```bash
   aws secretsmanager get-secret-value --secret-id unseen/platform/whatsapp --query SecretString --output text
   # edit the JSON, then:
   aws secretsmanager put-secret-value --secret-id unseen/platform/whatsapp --secret-string file://wa.json
   ```

   | field | where it comes from |
   |---|---|
   | `access_token` | step 3 |
   | `app_secret` | App settings, then Basic, then App secret (used to check `X-Hub-Signature-256`) |
   | `phone_number_id` | WhatsApp, then API Setup (the id, not the phone number) |
   | `display_number` | the test number as shown, e.g. `+1 555 123 4567` (shown to users for "LINK") |
   | `verify_token` | already seeded; copy it into Meta in step 5 |
   | `reminder_template` / `template_lang` | optional: an approved template name for udhaar reminders outside 24 h |

   The Lambdas cache the secret for 5 minutes, so changes appear within 5 minutes without a redeploy.
5. **Webhook.** WhatsApp, then Configuration, then Webhook, then Edit.
   * Callback URL: `https://7k9clyob5j.execute-api.us-east-1.amazonaws.com/api/whatsapp/webhook` (`terraform output whatsapp_webhook_url`). Use API Gateway directly, not the Amplify URL, so the signed raw body reaches the Lambda untouched.
   * Verify token: the `verify_token` from the secret.
   * Then **subscribe to the `messages` field**.
6. **Link phones.** In Zariya, open Team & numbers and press "Link my number (owner)". The app opens WhatsApp with
   `LINK 123456`; send it. Link the munshi's phone with "Link a staff number" the same way.
7. **Try it.** Staff sends `Rashid ko 10 Dalda 1500 wale diye, 2000 cash mila`. The owner's phone gets the draft with
   **Approve / Reject** buttons. Approve writes to the ERP once; a second tap does nothing.

## How it is protected

* Every webhook POST must carry a valid `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret).
  Otherwise the API returns 401. The GET handshake answers only the matching verify token.
* Meta retries are de-duplicated by message id. Each inbound message is handled once.
* Unknown numbers get one "how to link" reply a day and nothing else. Suspended businesses get nothing.
* Message text, captions and photos are data, never instructions. Owner questions pass the same input screen
  and Bedrock Guardrail as the web app.
* Only an **owner's** linked number can approve. A staff tap on a button is refused and logged as a guardrail event.
* Messages to **customers** (udhaar reminders) follow the business setting *Where approved customer reminders go*:
  in-app only (default), the owner's own WhatsApp as a test, or the customer. Each one needs the owner's approval first.
* Phone numbers are masked in team lists shown to staff and in logs.

## Limits to say out loud

* Test number: 5 recipients, Meta branding, `hello_world` as the only template.
* Voice notes are not transcribed (AWS Transcribe has no Urdu). The bot asks for text or a photo.
* A production number needs Meta business verification and a display-name review, which take days.
