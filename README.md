# Account Switcher for Codex

**Use a work, school and personal Codex login in VS Code, and switch between them in one click, with no logging out and back in.**

Ever had to sign out of Codex, sign in with your other account, and do it all again an hour later?
This extension saves each login once and puts the active account, and its usage, in the status bar.

![The active account and its 5-hour / weekly usage in the status bar](images/status-bar.png)

![Pick an account from the list to switch](images/account-picker.png)

## Features

- 🔀 **One-click switching:** click `Codex: work` in the status bar and pick an account.
- 📊 **Usage at a glance:** the status bar shows the 5-hour and weekly usage of the active account (`Codex: work 16%/30%`); hover for reset times.
- ➕ **Guided login for new accounts:** runs the Codex extension's own `codex login --device-auth` in a terminal and saves the account when you finish.
- ⌨️ **Keyboard shortcut:** `Ctrl+Alt+Shift+N` (`Cmd+Alt+Shift+N` on macOS) moves to the next saved account.
- 🔄 **Tokens stay fresh:** when Codex refreshes a login, the saved copy is updated too, so switching back just works.
- 🔒 **Local only:** no network requests, no telemetry, no servers. Logins never leave your machine.

## Quick start

1. **Install this extension:** open the Extensions view (`Ctrl+Shift+X`, `Cmd+Shift+X` on macOS), search for
   **Account Switcher for Codex** and click **Install**. Or press `Ctrl+P` and run
   `ext install AliMikaeili.account-switcher-for-codex`.
2. Make sure the official **Codex** extension is installed and you are signed in as usual.
3. Click `Codex: …` in the status bar → **Save current login…** and give it a name, for example `work`.
4. Click it again → **Add account (log in)…**. Open the link shown in the terminal, sign in with your
   other account (a private browser window helps) and enter the code. It is saved automatically.
5. From now on, click the status bar item to switch. The extension host restarts so Codex picks up the new login.

> Using Remote SSH, WSL or a dev container? Install the extension in the remote window too: it runs where Codex keeps its login.

## Commands

| Command | What it does |
| --- | --- |
| Codex Switcher: Switch Account | Pick a saved account (also: click the status bar) |
| Codex Switcher: Switch to Next Saved Account | Move to the next account in the list (`Ctrl+Alt+Shift+N`) |
| Codex Switcher: Add Account (login) | Log in a new account and save it |
| Codex Switcher: Save Current Login as Account | Save the login that is active now |
| Codex Switcher: Rename Account / Remove Account | Manage saved accounts |

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `codexSwitcher.afterSwitch` | `restartExtensionHost` | What happens after a switch: `restartExtensionHost`, `reloadWindow`, `ask` or `none` |
| `codexSwitcher.codexHome` | empty | Codex home folder. Empty = `$CODEX_HOME` or `~/.codex` |
| `codexSwitcher.loginCommand` | empty | Custom login command. Empty = the `codex` bundled with the Codex extension |

## Privacy and security

- Each login is a copy of `~/.codex/auth.json`, stored in `~/.codex-switcher/profiles/` with file mode `600` (readable only by you).
- Usage is read from Codex's own session logs in `~/.codex/sessions/`. Nothing is uploaded or sent anywhere.
- Removing an account deletes its saved copy; the active Codex login is not touched.

## Troubleshooting

- **Usage shows nothing for an account:** usage is only known after you have used Codex with that account at least once.
- **"Already saved" when adding an account:** you signed in with the same account again. Sign out of ChatGPT in the browser (or use a private window) and run *Add Account* again.
- **A `codex` CLI session still uses the old account:** running CLI sessions need to be restarted after a switch.

## Requirements

VS Code 1.80+ and the official Codex extension (or the `codex` CLI on your PATH). Developed on Linux (including Remote SSH); macOS should work, Windows is not tested yet.

---

Independent open-source project, MIT licensed. Not affiliated with, endorsed by or supported by OpenAI.
Each account stays subject to its own plan and to OpenAI's terms; the extension never switches accounts on its own.
