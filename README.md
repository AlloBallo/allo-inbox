# αλλο inbox

Send yourself notes, photos, links and reminders between your **iPhone** and your **Windows PCs**.
It does the same job as a WhatsApp group with only yourself in it, but it also has reminders, and you choose which device each note goes to.

- **Send to** everywhere, or only to the devices you pick (phone, PC, laptop…).
- **Remind me** in 1 hour, tonight, tomorrow, or at a time you pick.
- **On Windows**, notes stay pinned in a small panel on the right side of your screen until you tick them off. When a reminder is due, the panel opens by itself.
- **On iPhone**, it's a home-screen app with real notifications. You don't need the App Store or a Mac.
- **Reminders ring again** until you tap Done (every 15 min to 3 h, or off). Reminders that came due while a device was off ring as soon as it's back.
- **Photos and files** (up to 24 MB), and **link previews**.
- Works with the **iPhone Action button and Share Sheet** through Shortcuts.

Everyone runs their **own** copy of the server. The free Cloudflare plan is enough, so your notes stay in your own account.

---

## Download

The **Windows app** is on the [Releases page](../../releases/latest) (`allo-inbox-setup.exe`). You still need your own server (see below); the app asks for its address the first time it starts.

> Windows may say "Windows protected your PC" because the app isn't code-signed. Click **More info → Run anyway**.

---

## Set up your own server (about 10 minutes, free)

You need [Node.js](https://nodejs.org) and a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

```bash
npm install -g wrangler
wrangler login

git clone https://github.com/AlloBallo/allo-inbox.git
cd allo-inbox/server
cp wrangler.example.jsonc wrangler.jsonc

wrangler d1 create allo-inbox                   # copy the database_id into wrangler.jsonc
wrangler kv namespace create allo-inbox-files   # copy the id into wrangler.jsonc

node ../tools/gen-secrets.mjs                   # copy VAPID_PUBLIC into wrangler.jsonc
wrangler secret bulk ../tools/worker-secrets.json
rm ../tools/worker-secrets.json                 # keep tools/secrets.json private and safe

wrangler d1 execute allo-inbox --remote --file schema.sql
wrangler deploy                                 # prints your address: https://allo-inbox.<you>.workers.dev
```

In `wrangler.jsonc`, set `VAPID_SUBJECT` to any `https://` address or `mailto:` address you own. Apple's push service requires one.

### Connect the first device

The first device gets the secret key from `tools/secrets.json`:

- **Windows:** create `%APPDATA%\allo-inbox\seed.json` containing
  `{ "base": "https://allo-inbox.<you>.workers.dev", "key": "<APP_KEY from tools/secrets.json>" }`,
  then install and start the app. It only asks you to name the device.

After that, every other device pairs with a **6-digit code**: on a connected device, open **Settings → Show a pairing code**.

### iPhone

1. Open your server address in **Safari** → **Share** → **Add to Home Screen**.
2. Open the app **from the Home Screen icon**. Type the pairing code and name the phone.
3. Go to **Settings → Turn on notifications → Allow**.

### More Windows PCs or laptops

Install `allo-inbox-setup.exe`, then type your server address and a pairing code.

---

## iPhone Action button (optional)

In the **Shortcuts** app, make a new shortcut:

1. **Ask for Input** (Text, prompt "Note").
2. **Get Contents of URL**: `https://allo-inbox.<you>.workers.dev/api/quick`, Method **POST**.
   - Header `Authorization`: the **Bearer …** line from the app's **Settings → iPhone Shortcuts**.
   - Request Body **JSON**:
     - `text` = *Provided Input*
     - `to` = `PC`, which can also be a device name, `phone`, `everywhere`, or several separated by commas
     - `when` (optional) = `1h`, `30m`, `tonight`, `tomorrow` or `20:00`
3. **Show Notification** with the text "Sent ✓".

Then go to iPhone **Settings → Action Button → Shortcut** and pick it.

For the **Share Sheet**: make another shortcut with *Show in Share Sheet* turned on. Leave out *Ask for Input*, and set Request Body to **Form** with `file` = *Shortcut Input* and `to` = `PC`.

---

## How it's built

| Part | Where | What |
|---|---|---|
| Server | `server/src` | Cloudflare Worker. D1 holds notes and devices, KV holds photos and files, and a once-a-minute cron sends iPhone reminders using Web Push (VAPID, built with WebCrypto). |
| Phone app | `server/public` | Installable web app (PWA) with a service worker for push notifications. |
| Windows app | `desktop` | Electron. It reuses the same screens as the phone app (`npm run dist` copies them in) and adds the tray icon, Windows notifications, the pop-up panel and Ctrl+Alt+N. |
| Tools | `tools` | Key generator, icon generator, push-encryption test, live API test (`ALLO_BASE=… node tools/test-api.mjs`). |

Build the Windows installer:

```bash
cd desktop
npm install
npm run dist        # → desktop/dist/allo-inbox-setup.exe
```

Upgrading a server set up before repeat reminders existed: `wrangler d1 execute allo-inbox --remote --file migrate-v2.sql`.

**Privacy:** every request needs your secret key. Anyone who has that key can read your inbox, so never share `tools/secrets.json` or the Bearer line.

Fonts: Archivo, IBM Plex Mono and EB Garamond, all under the SIL Open Font License.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md). You're free to download, use, change and share αλλο inbox for **personal and other non-commercial use**. You may **not** sell it, resell it, or use it commercially. For commercial use, ask the author for permission first.

The bundled fonts keep their own license (SIL Open Font License).
