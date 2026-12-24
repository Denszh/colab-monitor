# Contributing

Thank you for your interest in improving **Colab Monitor**!

## Workflow

1. Fork the repository and create a feature branch from `main`.
2. Keep changes focused on a single feature or fix.
3. Follow [Conventional Commits](https://www.conventionalcommits.org/) in English (e.g. `feat: add billing day picker`, `fix: widen CU/hr column`).
4. Never commit personal paths, OAuth tokens, real `colab.log` files, or private endpoints.

## Local Checks

Before opening a pull request, run:

```bash
python3 scripts/check_repo.py
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
```

All checks should exit `0` with zero `issues` and zero `warnings`.
