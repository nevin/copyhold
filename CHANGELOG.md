# Changelog

## 1.5.0

**Paste without opening Copyhold**
- **Paste menu in any page.** Press Alt+Shift+V while typing in a text field to search your clips right there and paste one at the caret. With no field selected, choosing a clip copies it. The menu can't be read by the page, and fetches a clip's text only when you choose it.
- **Paste from Copyhold** in the right-click menu of text fields lists your pinned clips, your five most recent, and **Search all clips…**.
- **Paste queue.** Queue clips from a selection or a clip's menu (Q), or turn on **Collect copies to paste in order** in the ⋯ menu, then press Alt+Shift+N in each field to paste the next one. The toolbar badge counts what's waiting.

**Tidier history**
- **Similar copies merge.** Copying text that differs from a saved clip only in spacing or capitals updates that clip, keeping its category and tags. Pinned clips, snippets, and templates are never changed. You can turn this off in Settings.
- **One-click clean-ups** in Settings → Storage: remove duplicates, move clips you haven't used in 3 months, 6 months, or a year to the Trash, and delete images over 1 MB.

**More places and languages**
- **Sync pinned clips and snippets** between computers through your browser's own sync, when you turn it on. Masked, expiring, and image clips stay put, and sync pauses while the passphrase lock is on.
- **Translated** into Spanish, French, German, Portuguese (Brazil), and Hindi. Copyhold follows the browser's language.
- **Edge Add-ons package.** Each release includes `copyhold-<version>-edge.zip`, ready to upload to Partner Center.

## 1.4.1

- **Fixed: automatic saving could miss copies.** The background monitor used to stop after a minute without keyboard or mouse input and wait for Chrome to report activity again, so copies made soon after a pause could be missed until Copyhold was opened. It now keeps running, checks every three seconds while nothing new is copied and every second once something is, and stops only while the screen is locked.
- The automatic-saving dot checks the real state as soon as Copyhold opens, restarts the monitor if it isn't answering, and its tooltip says when it last saved a clip.

## 1.4.0

**Faster from clip to page**
- **Paste straight into the page.** Choosing a clip in the popup puts it into the text field you were typing in, and copies it too. Turn this off in Settings to copy only. On pages extensions can't reach, it copies.
- **Side panel.** Choose **Open in side panel** from the ⋯ menu to keep Copyhold beside the page (the sidebar in Firefox), and drag clips into any text field or app.
- **Snippet abbreviations.** Give a clip an abbreviation such as `;addr`, turn on **Expand snippet abbreviations** in Settings, and typing it in a web page puts the clip there. Copyhold asks for site access only when you turn this on.
- **Quick slots.** Pinned clips keep Alt+1 to Alt+9 in the order you pinned them, whatever the sort or search.

**Finding and managing clips**
- **Smarter search.** The best matches come first, the matched words are highlighted, and a typo in a longer word is forgiven.
- **Type filters and search keywords.** Filter by Links, Code, Images, Text, Emails, or Colours in one click, or type `cat:`, `sub:`, `tag:`, `type:`, `is:pinned`, `before:`, and `after:`.
- **Trash.** Deleted clips go to the Trash for 30 days, where you can restore them or delete them for good.
- **Combine clips.** Select several and combine them into one, separated by new lines, blank lines, commas, or spaces.
- **Keep formatting.** Copyhold keeps the formatted version of copied text and pastes it with its formatting. **Copy without formatting** (F in the actions menu) gives plain text.

**Help**
- **Keyboard shortcuts.** Press `?` to see every shortcut and search keyword.
- A one-time tip points out what's new.

## 1.3.2

Security and reliability fixes from a review.

- **Protected backups.** Export now protects the backup with a passphrase by default, encrypting the whole file; importing asks for it. Plain backups are still available.
- **Rules and category colours are encrypted under the lock**, since they name your categories and tags. Rules for clips saved while locked run when you next unlock.
- **Hidden previews stay hidden in Preview.** With **Hide clip previews** on, Preview now conceals a clip's text and image until you select **Reveal**, so opening Preview while sharing your screen doesn't show it.
- **Only web addresses open.** Open link and the source page open only `http` and `https` addresses, whatever a clip or a backup contains.
- **Safer backups.** Images in a backup must be PNG, JPEG, WebP, or GIF, and no larger than images Copyhold saves itself.
- **Rules can't stall saving.** Patterns are limited to 200 characters, and rules check the first 10,000 characters of a clip.
- **The command palette stays closed while Copyhold is locked.**
- **Changing the passphrase no longer saves the current clipboard again** while automatic saving is on.
- GitHub workflows run actions pinned to exact versions.

## 1.3.1

- **Title, content, and description.** Each clip shows its title, its content, and its description, with the category and tags after the description, so descriptions you write are visible in the list.
- **Expiry at a glance.** Clips that delete themselves show a small clock beside their age, amber in their last hour, instead of a line of text. Point at the age for the date, or open Preview.
- **More in Preview.** Preview lists the category, subcategory, tags, expiry, when the clip was saved and last copied, how many times it was copied, its length, how it's shown, and the page it came from.
- **Escape steps back.** The first Escape closes Preview or whatever is open; the next closes the popup.
- **Lighter and faster.** The popup renders 100 rows at first and builds each row's buttons only when you point at or highlight it, so it holds half as many page elements and shows clips sooner. The background wakes once a minute instead of up to three times.
- **Preview from the row.** Pointing at a clip, or highlighting it, now shows a Preview button beside Pin, Edit, and Delete, so you can read the whole clip without copying it or opening the menu.

## 1.3.0

**New**
- **Organize many clips at once.** Select clips, choose **Organize**, and set or remove a category, or add and remove tags, for all of them.
- **Auto-tag rules.** In Settings, add rules such as "links to github.com go to Work › Code" or "text containing invoice gets #billing". New clips are organized as they're saved, and **Apply to existing clips** tidies your history.
- **Category colours.** Give each category a colour in **Manage categories and tags**; rows and compact view show it.
- **Sort your clips** by most recent, most used, oldest, or A–Z. Pinned clips stay on top.
- **Templates.** Mark a clip as a template and copying it fills in `{date}`, `{isodate}`, `{time}`, `{datetime}`, `{weekday}`, and `{clipboard}`.
- **Copy as…** Copy a clip trimmed, as a single line, in upper, lower, or title case, as formatted or compact JSON, or URL-encoded or decoded. Press C in the actions menu, then the letter.
- **Source pages.** Text saved with **Save selection to Copyhold** remembers the page it came from, with a link back.
- **Command palette.** Press Cmd+K (Ctrl+K) to find any action, view, category, or tag by typing.
- **Storage overview.** Settings shows how many clips and images you have and how much space they use, warns when storage is nearly full, and can delete image clips.
- **Import and Export** are now in a bar under the clip list instead of inside Settings.
- **Fold away pinned clips.** Select the Pinned heading to collapse or expand it; Copyhold remembers your choice.

**A calmer, easier-to-read design**
- One header row: the automatic-saving dot, search, **Save**, and a **⋯** menu for everything else. The separate auto-save bar is gone.
- A slim view bar with All, Pinned, Filter, the clip count, and sort.
- Clips show at most three lines: title, text, and one muted line with the category and tags as plain text. How long ago it was used sits on the right; row buttons appear when you point at a clip or highlight it.
- Untitled text clips show two lines in the popup, so messages are readable at a glance.
- Import and Export are small links under the list.

**Improved**
- Row buttons line up with the first line of each clip.
- Screen readers get a clearer list: categories, tags, and the source page are read with each clip, and the pinned toggle is reachable. Automated accessibility checks now run on every view.

## 1.2.0

To install, download **copyhold-chromium.zip**, unzip it, open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked**, and choose the `copyhold` folder. To update, replace the folder's files and select the reload button on Copyhold's card. Your clips are kept.

**New**
- **Categories, subcategories, and tags.** Give each clip a category and subcategory and any number of tags. Filter the list by category, subcategory, and tags (clips must have every chosen tag), select a tag on a clip to filter by it, or type `#tag` in search. Rename, merge, or delete categories and tags across all clips from Settings.
- **The editor saves as you type.** Changes are saved a moment after you stop typing, and Done or Escape closes the editor.
- **Passphrase lock.** Encrypt every clip's text and images with a passphrase. Copyhold keeps saving while locked, locks again after the time you choose, and locks when your computer locks.
- **Sensitive text detection.** Text that looks like a password, API key, access token, private key, or card number is masked automatically. You can choose to skip it instead, or save it like other text.
- **Image clips.** Save copied images with Save clipboard, or turn on automatic image saving. Images show as thumbnails and copy back as images.
- **Save without opening Copyhold.** Press Alt+Shift+S to save the clipboard, or right-click selected text and choose Save selection to Copyhold. The toolbar icon confirms the save.
- **No more duplicates.** Copying something you already saved moves that clip to the top instead of saving it again.
- **Automatic saving in Firefox.**

**Improved**
- Large histories open faster: the first screenful loads from an index before the rest.
- Copyhold's text can now be translated.

**Under the hood**
- The popup code is split into modules, with ESLint and type checking.
- End-to-end tests run the real extension in Chrome and Firefox on every change.
- Pushing a version tag builds, tests, and publishes the release.

## 1.1.0

- Compact list density, row actions for pin, edit, and delete, and instant delete with Undo.
- Select all with bulk Copy, Pin, and Delete; an auto-save switch in the header; an eye button that hides clip text for screen sharing.
- History size setting, idle pause for the background monitor, and much faster search and opening with large histories.

## 1.0.0

The first release of Copyhold, a private, keyboard-first clipboard manager for Chrome and Edge.

- Search, arrow keys, and Enter to copy; Alt+1 to Alt+9 copy by position.
- Optional automatic saving that asks first, pauses on request, and stops while the computer is idle or locked.
- Mask or hide sensitive clips, set clips to expire, and cap the history size.
- No network access, no analytics, no accounts.
