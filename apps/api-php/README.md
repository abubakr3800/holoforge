# Holoforge native PHP API

Plain PHP 8.1+ and MySQL/MariaDB. No framework, no Composer. Same contract as `docs/API_BUILDER.md`.
Setup and deploy: `docs/DEPLOY_XAMPP_NAMECHEAP.md`. How it works: `docs/learn/10-native-php-api-and-one-list.md`.

## Tests (API running, a test database, two test people)
```
# contract (token mode), from the repository root
HF_CONTRACT_URL=http://localhost/holoforge3/apps/api-php/api/v1 HF_EMAIL=a@x.com HF_PASSWORD=... \
HF_OUTSIDER_EMAIL=b@x.com HF_OUTSIDER_PASSWORD=... npm run test:contract -w apps/web

# security checks (cookie session, CSRF, isolation, cool-down), from apps/api-php
HF_URL=http://localhost/holoforge3/apps/api-php/api/v1 HF_EMAIL=a@x.com HF_PASSWORD=... \
HF_OTHER_EMAIL=b@x.com HF_OTHER_PASSWORD=... node --test tests/http.test.mjs
```
Use a throw-away database: the tests create projects, and the cool-down test records failed sign-ins for the test address.
