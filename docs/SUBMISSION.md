# Submission: AWSome Build Hackathon 1.0 (draft, check before sending)

**Due:** Sat 12 Dec 2026, 09:00 PKT.

| Field | Value |
|---|---|
| Product | Zariya AI |
| Team / members | _fill in: Yaseen, Areeb_ |
| Tracks | Orders & Operations (primary), Growth, People & Teams |
| GitHub | https://github.com/AREEBKHAN123/zariya-ai (copy of mindofyaseen/zariya-ai with the latest work) |
| Live app | https://main.dmu9vgoho7rgs.amplifyapp.com (press "Demo shuru karein", no sign-up needed) |
| Demo video | _fill in: public link_ |

## Short description

**Who it's for:** Pakistani small businesses (distributors, kiryana stores, wholesalers) that run on WhatsApp, Excel and a paper khata.

**The problem:** ERPs fail in these businesses because someone has to type everything in: first the old data, then every sale, payment and parchi, every day.

**What it does:** Zariya AI moves a shop's WhatsApp chats, Excel sheets and photos of bills into a real ERP (Odoo, ERPNext and others). It cleans the data first and shows every fix with its proof. After that, staff keep sending WhatsApp messages and photos as they do today. Zariya turns each one into a draft entry, and the owner approves it with one tap on WhatsApp. The owner can ask questions in Roman Urdu ("sab se zyada udhaar kis pe hai?"). The owner also gets an 8 AM report, and Zariya finds sales that never reached the books, and drafts polite udhaar reminders.

**Human approval and data:** nothing is written to an ERP or sent to a customer without the owner's approval. Every number is computed by code, not guessed by the AI. All demo data is fictional and labelled.

**AWS:** Lambda, API Gateway, Step Functions (approval step), DynamoDB, S3 + KMS, Secrets Manager, Amazon Bedrock with Guardrails, Cognito, EventBridge Scheduler, Amplify Hosting, CloudWatch, CloudTrail, EC2 (Odoo and ERPNext).

## Before sending

- [ ] The repo has the latest commits (pushed to AREEBKHAN123/zariya-ai)
- [ ] The demo button works on the live app
- [ ] Video link is public
- [ ] Team names and tracks filled in
