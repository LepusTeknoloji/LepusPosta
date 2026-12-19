# Contributing to Lepus Posta

Thank you for your interest! Bug reports, translations and pull requests are welcome.

## Before you start
- For a larger change, open an issue first so we can agree on the approach.
- The UI and most code identifiers are in Turkish (e.g. `hesap` = account, `posta` = mail,
  `takvim` = calendar, `gorev` = task, `ajan` = agent, `kural` = rule, `onay` = approval).
  New code should follow the naming style of the file it lives in.
- Translations: the interface strings are inline in `frontend/src`; an i18n layer would be a welcome
  contribution. Please discuss the approach in an issue first.

## Development setup
See *Development* in the [README](README.md). Tests need a throw-away PostgreSQL database:

```bash
cd backend
LEPUSPOSTA_TEST_DB=postgresql:///lepusposta_test uv run pytest -q
cd ../frontend && npm run build
```

Tests use a fake IMAP/SMTP server (`backend/tests/conftest.py`); no real mailbox is needed.

## Pull requests
- Keep each PR focused; add or update tests for behaviour changes.
- `pytest` and `npm run build` must pass (CI runs both).
- Do not remove or hide the "Powered by Lepus Posta" notice (see [NOTICE](NOTICE)).
- By submitting a contribution you agree that it is licensed under the project's licence
  (AGPL-3.0 with the additional terms in NOTICE).
