# Store listing drafts

Text to paste into the Chrome Web Store developer dashboard, Microsoft Edge Add-ons (Partner Center), and Firefox Add-ons (AMO). Review every answer against the dashboard's current wording before submitting; the forms change from time to time.

## Basics

- **Name:** Copyhold
- **Summary (132 characters max):** Save, organize, and reuse text and images from your clipboard.
- **Category:** Productivity → Tools (Chrome); Productivity (Firefox)
- **Languages:** English, Spanish, French, German, Portuguese (Brazil), and Hindi. The store picks the extension's name and summary in the browser's language from `_locales`.

## Detailed description

> Copyhold keeps the text you copy so you can find it and use it again.
>
> **Save what you copy.** Select Save clipboard, press Alt+Shift+S, or right-click selected text and choose Save selection to Copyhold. Turn on automatic saving and Copyhold saves text, and images if you like, as you copy. Automatic saving is off until you choose to turn it on, and you can pause it at any time. Copying something you already saved moves it to the top instead of saving a duplicate.
>
> **Find it fast.** Open Copyhold with Alt+Shift+Y, type to search, use the arrow keys, and press Enter to copy. Alt+1 to Alt+9 copy the first nine clips. Pin the clips you use most. Search stays instant with thousands of clips.
>
> **See more at once.** Switch to compact view for one line per clip, with when you last used it and how long it is. Pin, edit, or delete right from the row, and undo a delete if you change your mind.
>
> **Work with many clips.** Select all, then copy, pin, or delete them together.
>
> **Organize it.** Give clips colour-coded categories, subcategories, and tags, organize many at once, and let rules sort new clips for you. Filter by any of them, sort by most used, or type #tag in search. Edits save as you type.
>
> **Straight into the page.** Choose a clip and it goes into the field you were typing in. Press Alt+Shift+V in any text field to search your clips right there, or right-click it for Paste from Copyhold. Keep Copyhold in the side panel and drag clips anywhere, or type an abbreviation like ;addr to expand a snippet.
>
> **Paste in order.** Queue clips, or collect copies as you make them, then press Alt+Shift+N to paste each one in turn into a form.
>
> **On all your computers.** Turn on sync to share pinned clips and snippets through your browser's own sync.
>
> **Tidy by itself.** Copies that differ only in spaces or capitals count as one clip, and Settings removes duplicates, old clips, and large images in one click.
>
> **Find it fast.** Search ranks the best matches first and forgives typos, with filters for links, code, images, and more. Deleted clips wait 30 days in the Trash.
>
> **Work faster.** Templates fill in the date or your clipboard. Copy as uppercase, a single line, or formatted JSON. Press Cmd+K or Ctrl+K to run any command.
>
> **Lock it with a passphrase.** Encrypt every clip's text and images. Copyhold keeps saving while locked, and locks again when you step away.
>
> **Keep sensitive text out of sight.** Text that looks like a password, API key, or card number is masked automatically, or skipped if you prefer. Mask or hide any clip's preview, or hide every preview with one click while you share your screen. Set clips to delete themselves after an hour, a day, a week, or on a date you choose, give all new clips a default retention period, or cap your history size.
>
> **Private by design.** Your clips stay in your browser profile. Copyhold has no servers, no accounts, no analytics, and makes no network requests.
>
> **Back up and move.** Export your clips as a JSON file and import them into another browser.
>
> Works in Chrome, Edge, and Firefox.

## Chrome privacy practices tab

**Single purpose:**

> Copyhold saves text from the clipboard so the user can search for it and copy it again.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `clipboardRead` | Reads plain text from the clipboard when the user selects Save clipboard, and, only if the user turns on automatic saving, about once a second in the background to save newly copied text. |
| `clipboardWrite` | Copies a saved clip back to the clipboard when the user selects it. |
| `alarms` | Deletes clips whose expiry date has passed and trims the history to the user's chosen size about once a minute, ends a 15-minute pause of automatic saving, and locks the optional passphrase lock again after the user's chosen time. |
| `activeTab` | Pastes a clip into the text field the user was typing in, on that tab only, after the user acts: choosing a clip in the popup, pressing the paste menu (Alt+Shift+V) or Paste next (Alt+Shift+N) shortcut, or choosing Paste from Copyhold in the right-click menu. No access to any page until then. |
| `scripting` | Inserts the chosen clip at the caret and shows the paste menu in the active tab (with `activeTab`), and, only if the user turns on snippet expansion and grants site access, registers the script that expands their abbreviations. |
| `sidePanel` | Opens Copyhold in the side panel when the user chooses Open in side panel. |
| Optional host access `<all_urls>` | Requested only when the user turns on snippet expansion, to watch for their abbreviations as they type in web pages. Never requested at install; removed when turned off. |
| `contextMenus` | Adds "Save selection to Copyhold" when the user right-clicks selected text, and "Paste from Copyhold", listing pinned and recent clips, when they right-click a text field. Only the selected text is received, and only when the user chooses the item. |
| `idle` | Stops the background clipboard monitor while the screen is locked, and restarts it on unlock. Also locks the optional passphrase lock when the computer locks. Only the active, idle, or locked state is read. |
| `offscreen` | Reads the clipboard from an offscreen document, because a service worker cannot access the clipboard. The document is created only while automatic saving is on and not paused, or for a moment when the user presses the Save clipboard keyboard shortcut. |
| `storage` | Holds the unlocked encryption key in session storage, which stays in memory and is cleared when the browser closes, while the user's optional passphrase lock is unlocked, along with one-time tokens for an open paste menu. Only if the user turns on sync, puts their pinned clips and snippets in the browser's sync storage so their other computers get them; the browser's own sync carries them, and Copyhold makes no network requests. |

**Remote code:** No, I am not using remote code. All JavaScript is included in the package.

**Data usage:** Copyhold stores clipboard text the user saves, but only locally in the browser profile; Copyhold transmits nothing off the device. If the user turns on the optional sync, pinned clips and snippets go into `chrome.storage.sync`, which the browser's own sync carries to the user's other devices; the developer never receives them. Check the dashboard's current definition of "collect". If it covers data stored only on the device, declare **Website content** or **Personally identifiable information** as appropriate, since copied text can include either. If it covers only data sent off the device, declare nothing.

Certify all three statements:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** the public address where `PRIVACY.md` is hosted, for example a GitHub Pages page.

## Microsoft Edge Add-ons

Upload `copyhold-<version>-edge.zip` in [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview). It's the same package as Chrome's, named for Edge, and each GitHub release includes it.

1. In Partner Center, choose **Create new extension** and upload the zip. Later versions go to the same extension with **Update**.
2. **Availability:** Public, in all markets.
3. **Properties:** the category, privacy policy URL, website, and support address below. Copyhold has no age-restricted content and makes no network requests.
4. **Store listings:** add English, then each language Copyhold is translated into (Spanish, French, German, Portuguese (Brazil), and Hindi) if you translate the description too; otherwise English is shown everywhere.
5. **Submit**, with the certification notes below.

Edge reads the same permissions as Chrome; the justifications in the Chrome table apply word for word.

- **Category:** Productivity
- **Search terms (up to 7):** clipboard, clipboard manager, clipboard history, copy paste, snippets, text expander, paste
- **Description, summary, and privacy answers:** reuse the Chrome text above. Partner Center asks for a short description (up to 250 characters) and a description; the summary and detailed description fit.
- **Privacy policy URL** and **Website:** as in the Package section below.
- **Store listing images:** the same screenshots (1280×800) and the small promo tile (440×280). Edge also accepts an optional 1400×560 tile.
- **Notes for certification:** "Copyhold is a local clipboard manager. It makes no network requests of its own; the optional sync of pinned clips uses the browser's built-in sync storage. Automatic capture is off until the user turns it on from the popup; Save clipboard and the Alt+Shift+S shortcut work without it. To try the paste menu, click in any text field and press Alt+Shift+V."
- Edge reviews usually take a few business days. Updates are uploaded the same way, with a higher `version`.

## Firefox Add-ons notes

- Upload `copyhold-<version>-firefox.zip`.
- The manifest declares `data_collection_permissions: { required: ["none"] }`, which matches: no data leaves the device.
- The code is not minified or bundled, so no separate source upload is needed.
- Automatic saving works in Firefox from the background page. Firefox may pause it briefly while the background page is suspended; an alarm wakes it every 30 seconds.

## Images

Ready to upload from `docs/store-assets/`, made from the real popup with sample clips by `npm run screenshots`:

| Asset | File | Size |
|---|---|---|
| Store icon | `icon-128.png` (same as `src/icons/128.png`) | 128×128 |
| Screenshot 1 | `screenshot-1.png`: the popup and search | 1280×800 |
| Screenshot 2 | `screenshot-2.png`: the passphrase lock | 1280×800 |
| Screenshot 3 | `screenshot-3.png`: sensitive-text settings | 1280×800 |
| Screenshot 4 | `screenshot-4.png`: compact view with an image clip, dark theme | 1280×800 |
| Screenshot 5 | `screenshot-5.png`: filtering by category and tag | 1280×800 |
| Small promo tile | `promo-small-440x280.png` | 440×280 |
| Marquee promo tile (optional) | `promo-marquee-1400x560.png` | 1400×560 |

## Package

Upload `copyhold-<version>-chromium.zip` from `npm run package`, or download it from the matching GitHub release. It has `manifest.json` at the root, as the store requires. Don't upload `copyhold-chromium.zip`, which wraps the files in a folder for manual installs.

Privacy policy URL: https://nevin.github.io/copyhold/privacy.html
Website: https://nevin.github.io/copyhold/
Support: https://github.com/nevin/copyhold/issues
