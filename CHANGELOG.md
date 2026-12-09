# Changelog

All notable changes to RM Live. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- L1 accounts: sign up, email verification by link, log in and out, password reset by email, change name and password. Passwords are hashed with scrypt; sessions are host-only cookies stored as hashes; logins are throttled and email sends rate-limited; sign-up and reset never reveal whether an address has an account. Mail goes through Amazon SES in production and to `data/mail` in development. New pages: log in, create an account, confirm email, forgot and reset password, and your account.
- L0 foundations: server (Express 5, SQLite with migrations, health route, security headers, JSON error shape), club subdomain routing from the host name with a reserved-name list, `GET /api/v1/site`, and the Vue 3 web shell with themes. CI runs lint, types, tests, SPDX, token and license checks.
