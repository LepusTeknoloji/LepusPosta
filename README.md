# Lepus Posta

**Self-hosted webmail, calendar and to-do list for teams, with optional AI agents that ask before they act.**

Lepus Posta runs on top of the mail server you already have. It talks to your mailboxes over
standard IMAP and SMTP, so there is nothing to migrate: your mail stays on your server. On top of
it, Lepus Posta adds a fast multi-account web interface, a shared company address book, a
calendar, a to-do list, server-side rules and AI agents.

![Mail view](docs/screenshots/mail.png)

> **Language note:** the user interface is in **Turkish** today, and so are most code
> identifiers and comments. The setup wizard is available in English and Turkish.
> Translations are welcome; see [Contributing](CONTRIBUTING.md).

## Features

**Mail**
- Several mailboxes per user, with one click to switch between them; each user signs in with
  their own mailbox password (no separate passwords to manage).
- Message list with previews, conversation (thread) grouping, multi-select and bulk actions,
  and a reading pane on the right or below (resizable), or in a pop-up window.
- Rich-text editor, attachments, reply / reply all / forward, drafts.
- Folders (create, delete, move), coloured labels stored as IMAP keywords, search.
- Server-side **rules** (sender / subject contains → move to folder, move to Junk, label, mark as read, move to Trash, hand to an agent).
- **Mark as junk** (one message or many): moves mail to the Junk folder (created if the server has none) and offers a rule
  for that sender or their whole domain.
- **Move and remember**: after you move mail from one sender to a folder, LepusPosta offers a rule that sends their future mail
  (or their whole domain) there. If a rule for that sender already exists, it offers to change it instead.
- **Nightly clean-up** (per mailbox, off by default): every night after 00:00, mail older than
  N days in the Inbox is deleted or moved to Trash. Mail you moved to a folder, labelled or starred is
  never touched. The Junk folder can be emptied the same way, at the end of each day or after N days.

**Calendar and to-do**
- Month, week, day and agenda views; meeting invitations (iCalendar) are picked up from
  incoming mail.
- **Shared calendars**: open your calendar to colleagues in the same company, as busy times only,
  full details, or with permission to add and change events. Shared calendars appear next to your own
  and can be switched on and off. Events marked private always show as "busy".
- **Video meeting link** on events and invitations (Jitsi, Google Meet, Teams, Zoom are recognised in
  incoming invites). With `LEPUSPOSTA_JITSI_ADRES` set, one click creates a room on your own Jitsi server.
- To-do lists with due dates, reminders (in-app and by e-mail), "show in calendar", and
  quick entry in plain language (e.g. *"call Ayşe tomorrow 10:00"*; the parser understands Turkish).
- Turn any e-mail into a task with one click; the task links back to the message.

**People and teams**
- Personal address book with vCard import and export, and autocomplete while writing.
- Company directory: users on the same domain can see each other.
- Admin screen for domains (IMAP/SMTP servers) and users.

**AI (optional, bring your own key)**
- ✨ actions on any message: summarise, draft a reply, translate, turn a meeting into a calendar event,
  or run one of your agents on it.
- **Agents** that run on a schedule, when new mail arrives, or from a rule. They can draft
  replies, label, move, create calendar events or tasks, and send you a summary.
- **Approval first:** an agent never sends an e-mail or changes your calendar on its own. Each such
  action waits in an approval queue until you accept, edit or reject it.
- Each user connects their own provider and key: Anthropic Claude (recommended), OpenAI,
  DeepSeek, Google Gemini or OpenRouter. Each user also sets a monthly spending limit.
- Personal data masking: national ID numbers, IBANs, card and phone numbers are masked before text leaves
  your server.

**Responsive**: works on phones and tablets as well as on desktop.

| | | |
|---|---|---|
| ![Calendar](docs/screenshots/calendar.png) | ![Tasks](docs/screenshots/tasks.png) | ![Agents](docs/screenshots/agents.png) |
| ![Mobile](docs/screenshots/mobile.png) | ![Mobile message](docs/screenshots/mobile-message.png) | ![Setup](docs/screenshots/setup.png) |

## Quick start (Docker)

Requirements: Docker with the Compose plugin, and an existing IMAP/SMTP mail server.

```bash
git clone https://github.com/LepusTeknoloji/LepusPosta.git
cd LepusPosta
cp .env.example .env
# edit .env: set POSTGRES_PASSWORD (any long random string)
#            and LEPUSPOSTA_GUVENLI_CEREZ=0 if you test over plain http://localhost
docker compose up -d
docker compose logs app | grep -A1 "setup code"
```

Open <http://localhost:8055> and complete the setup wizard:

1. Enter the **setup code** printed in the log. Only someone who can read the server log can
   claim a new installation.
2. Add your **mail domain(s)**. Lepus Posta tries to detect the IMAP and SMTP servers
   (`mail.`, `imap.`, `smtp.` and the MX hosts); you can correct them.
3. Sign in as the **first administrator** with a mailbox on that domain.

After that, anyone with a mailbox on a registered domain can sign in with their mail password.

For production, put Lepus Posta behind a reverse proxy with HTTPS (see
[`deploy/nginx-lepusposta.conf`](deploy/nginx-lepusposta.conf)), keep `LEPUSPOSTA_BIND=127.0.0.1`
and set `LEPUSPOSTA_GUVENLI_CEREZ=1` and `LEPUSPOSTA_ADRES=https://your-host`.

### Upgrading

```bash
git pull
docker compose up -d --build
```

Database migrations run automatically at start-up.

### Backups

Back up **both** of these:
- the PostgreSQL database (`docker compose exec db pg_dump -U lepusposta lepusposta > backup.sql`);
- the `data` volume, which holds the encryption keys (`anahtar.key`, `oturum.key`). Without the
  key file, stored mailbox passwords and AI keys cannot be decrypted.

Mail itself lives on your mail server and is not part of the Lepus Posta backup.

## Manual install (systemd + nginx)

Tested on Debian 12 with PostgreSQL 15.

```bash
# 1. system user, database
sudo useradd --system --home /var/www/lepusposta --shell /usr/sbin/nologin lepusposta
sudo -u postgres createuser lepusposta
sudo -u postgres createdb -O lepusposta lepusposta

# 2. code and dependencies (needs uv: https://docs.astral.sh/uv/ and Node.js 22)
sudo mkdir -p /var/www/lepusposta && sudo chown lepusposta: /var/www/lepusposta
sudo -u lepusposta git clone https://github.com/LepusTeknoloji/LepusPosta.git /var/www/lepusposta/app
cd /var/www/lepusposta/app
(cd frontend && sudo -u lepusposta npm ci && sudo -u lepusposta npm run build)
sudo -u lepusposta env UV_PROJECT_ENVIRONMENT=/var/www/lepusposta/venv \
     uv sync --frozen --no-dev --project backend

# 3. configuration
sudo tee /var/www/lepusposta/env >/dev/null <<'ENV'
LEPUSPOSTA_DB=postgresql:///lepusposta
LEPUSPOSTA_VERI=/var/www/lepusposta/veri
LEPUSPOSTA_GUVENLI_CEREZ=1
LEPUSPOSTA_ADRES=https://mail.example.com
ENV

# 4. services and web server
sudo cp deploy/lepusposta-api.service deploy/lepusposta-isci.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now lepusposta-api lepusposta-isci
sudo journalctl -u lepusposta-api | grep -A1 "setup code"
# copy deploy/nginx-lepusposta.conf to /etc/nginx/sites-enabled/, set your host name, get a certificate
```

`lepusposta-api` serves the web interface and the API. `lepusposta-isci` is the background
worker for rules, agents, reminders, calendar invitations and the nightly clean-up. Run only
one worker; a second one exits on its own.

## Configuration

All settings are environment variables. Keys and passwords are **never** set here: mailbox
passwords and AI keys are entered by each user in the interface and stored encrypted.

| Variable | Default | Meaning |
|---|---|---|
| `LEPUSPOSTA_DB` | `postgresql:///lepusposta` | PostgreSQL connection URL |
| `LEPUSPOSTA_VERI` | `backend/veri` | Data directory; encryption keys are generated here on first start |
| `LEPUSPOSTA_ADRES` | — | Public URL, used for links in notification e-mails |
| `LEPUSPOSTA_GUVENLI_CEREZ` | `0` | `1` sends the session cookie over HTTPS only; set it in production |
| `LEPUSPOSTA_KURULUM_KODU` | random | Fixed setup code instead of the generated one |
| `LEPUSPOSTA_DB_HAVUZ` | `12` | Database connections per process |
| `LEPUSPOSTA_ISCI_PARALEL` | `16` | Mailboxes the worker processes in parallel |
| `LEPUSPOSTA_FRONTEND` | `frontend/dist` | Built web interface to serve |
| `LEPUSPOSTA_JITSI_ADRES` | — | Your Jitsi server (e.g. `https://meet.example.com`); enables "Jitsi room" in the event form |

## AI and privacy

AI features are off until a user adds their own API key under *Profile › AI*. Requests go
directly from your server to the provider the user chose; nothing passes through Lepus Teknoloji.
Masking is on by default. Usage and cost are recorded per user, and requests stop at the monthly
limit the user set. Every action an agent wants to take that sends mail or changes data waits for
the user's approval.

## Security

- Mailbox passwords and AI keys are encrypted at rest (Fernet) with a key kept in the data directory.
- Sessions are signed cookies (HttpOnly, SameSite); state-changing requests require a custom header
  against CSRF; failed sign-ins are rate-limited.
- TLS to the mail server is always verified. The per-domain "check certificate name" option
  only relaxes the host name check for servers whose certificate is issued to another name.

Please report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Development

```bash
# backend (Python 3.12+, uv)
cd backend
uv sync
LEPUSPOSTA_DB=postgresql:///lepusposta uv run uvicorn lepusposta.ana:app --reload --port 8055
uv run python -m lepusposta.isci          # worker, in another terminal

# frontend (Node 22): dev server on :5173 with API proxy to :8055
cd frontend && npm ci && npm run dev

# tests need an empty PostgreSQL database that may be wiped
LEPUSPOSTA_TEST_DB=postgresql:///lepusposta_test uv run pytest -q
```

Stack: FastAPI, psycopg 3, PostgreSQL · React 19, Vite, FullCalendar, TipTap.

## License

Lepus Posta is free software under the **GNU Affero General Public License v3.0** ([LICENSE](LICENSE))
with **additional terms** under Section 7 ([NOTICE](NOTICE)):

- **Attribution required:** every user interface of Lepus Posta, or of a work based on it, must
  keep a visible **"Powered by Lepus Posta"** notice linking to
  **[lepusteknoloji.com](https://lepusteknoloji.com)** on the sign-in screen and in the About section.
- The names *Lepus*, *Lepus Posta* and *Lepus Teknoloji* and their logos are not licensed for other use.
  Modified versions must not be presented as the official release.
- If you run a modified version as a network service, the AGPL requires you to offer its source
  code to its users.

Need different terms (e.g. a white-label or commercial licence) or professional support?
Contact us at [lepusteknoloji.com](https://lepusteknoloji.com).

---

Made by [Lepus Teknoloji](https://lepusteknoloji.com).

## Add-on modules

Lepus Posta can load separately sold add-on modules. Their code is not part of this repository.
Copy a module's folder into the module directory (`LEPUSPOSTA_MODUL_DIZINI`, default `<data>/moduller`,
i.e. `/data/moduller` in Docker), restart the app and the worker, then enter the licence key under
**Yönetim › Ek modüller**. Until a valid key is entered the module stays off: its API answers 404, it has no menu
entry and its database tables are not created. A module can also be installed as a Python package that
declares the `lepusposta.moduller` entry point. See `backend/lepusposta/moduller.py` for the module contract.
