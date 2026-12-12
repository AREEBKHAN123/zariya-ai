# Zariya AI: demo video script (about 3 minutes)

The video shows the live app doing the real work. The slides tell the story; the video proves it works.
All data in the demo is fictional (Al-Noor Traders, a made-up Karachi wholesaler).

## 1. Before you record (10 minutes)

**Tools (all free, already on Windows):**
- **Clipchamp** (Start menu → Clipchamp → Record → Screen and camera), or
- **Xbox Game Bar**: press `Win + Alt + R` to start and stop. It records one app window, which is fine for the browser.
- A phone earphone mic is better than the laptop mic. Record in a quiet room.

**Set up the screen:**
1. Turn on Do Not Disturb (Windows: Settings → System → Notifications → Do not disturb) and mute WhatsApp desktop.
2. Open Chrome with **one tab**: https://main.dmu9vgoho7rgs.amplifyapp.com. Press `F11` for full screen. Zoom to 110% (`Ctrl +`) so text is readable in the video.
3. Press **Demo shuru karein** once and check you land on **Aaj ka khata**.
4. Go to **WhatsApp → Approvals** and **Reject** any old test drafts, so the queue starts empty.
5. Keep the photo `sample_data\al_noor_traders\parchi_1_rashid.png` ready in a File Explorer window.
6. Do one full practice run without recording. Answers that took a few seconds the first time come back faster on the second run (they are cached).

**Recording rules:**
- Speak slowly. Pause one second after each click so the viewer sees what changed.
- If something is slow, keep talking about what it is doing. Cut the wait later in Clipchamp.
- If something fails, stop, and record that scene again. Scenes are joined in Clipchamp.

## 2. Scene by scene

| Time | Screen | Do this | Say this |
|---|---|---|---|
| 0:00–0:15 | Slide 1 (or the sign-in page) | Nothing | "Pakistani shops run on WhatsApp, Excel and parchis. ERPs fail because someone has to type everything in. Zariya AI does that typing, and the owner only approves." |
| 0:15–0:25 | Sign-in page | Press **Demo shuru karein** | "This is the live app on AWS. Judges can try it with this button, no sign-up." |
| 0:25–0:35 | **Aaj ka khata** | Point at yesterday's sale, cash in, total udhaar | "This is the owner's daily ledger: yesterday's sales, cash received and who owes money." |
| 0:35–1:10 | **Migrate** | Press **Small shop** (fictional sample files), then **Analyse files**. When the **Data X-ray** appears, scroll slowly through the fixes. Press **Approve and migrate**. | "We give Zariya the shop's messy Excel, a WhatsApp chat and parchi photos. It cleans them: Rashid bhai and Rasheed are the same customer, 4.5k becomes 4,500. Every fix shows its proof. Nothing goes into the ERP until the owner approves this exact plan." |
| 1:10–1:40 | **WhatsApp** | In the phone simulator, type `Rashid ko 10 Dalda diye, 2000 cash mila` and send. Show the draft reply. Open **Approvals** and press **Approve**. | "Now daily work. Staff send a normal WhatsApp message. Zariya turns it into a draft sale with the right price and udhaar, computed by code, not guessed. The owner taps Approve and it is written to the ERP." |
| 1:40–1:55 | **WhatsApp** | Send the parchi photo from the simulator | "A photo of a handwritten parchi works the same way." |
| 1:55–2:15 | **Ask** | Type `sab se zyada udhaar kis pe hai?` | "The owner asks in Roman Urdu and gets the answer with a chart, and every number links back to its source." |
| 2:15–2:35 | **Leakage & credit** | Open **Maal gaya, bill nahi**, then **Galti Pakar** | "Zariya compares the chat, the sheet and the parchis. Here, goods delivered on WhatsApp were never billed. And here the same sale has different numbers in two places, shown side by side: the owner decides." |
| 2:35–2:50 | **Udhaar recovery** | Show a reminder draft, then press **Preview** on **Subah ki report** | "It drafts polite udhaar reminders, and every morning at 8 the owner gets this report. Nothing is sent to a customer without approval." |
| 2:50–3:00 | **Audit log**, then slide 6 | Scroll the audit log once | "Every approval is recorded: who, when and what. Zariya AI: WhatsApp aur Excel se ERP tak. Shukriya." |

If you are short on time, drop the parchi photo scene and the recovery scene. The core is: Migrate → WhatsApp draft → Approve → Ask.

## 3. Edit and upload (10 minutes)

1. In Clipchamp, put the scenes in order, cut any waiting, and add slide 1 at the start and slide 6 at the end (export the slides as images: PowerPoint → File → Export → PNG).
2. Export at **1080p**.
3. Upload to **YouTube as Unlisted** (anyone with the link can watch) or **Google Drive** with sharing set to **Anyone with the link**.
4. Open the link in a private window to check it plays without signing in.
5. Put the link in `docs/SUBMISSION.md` and the submission form.

## 4. If something goes wrong while recording

| Problem | What to do |
|---|---|
| Migration takes long | Keep talking, then cut the wait in editing |
| A draft looks wrong | Press **Reject**, say "the owner can reject anything", and continue. That is the safety design. |
| Ask is slow | Ask once before recording; the second answer is cached and fast |
| The demo button fails | Refresh once; the demo session lasts 2 hours |
