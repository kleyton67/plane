# Plane all-in-one deploy

A single Docker Compose stack with everything Plane needs: Postgres, Valkey,
RabbitMQ, MinIO, the API, the worker and beat containers, the four front ends
(web, admin, space, live) and Caddy in front of all of them.

```
plane/
├── docker-compose-allinone.yml
├── proxy/
│   ├── Dockerfile                # caddy:2.11.4-alpine with the Caddyfile baked in
│   ├── Caddyfile
│   └── trust-ca.sh
├── deploy/all-in-one/
│   ├── env/                      # templates for .env and apps/*/.env
│   └── scripts/                  # envs, certs, deploy, update, ip6tables
├── .env                          # generated (root)
├── apps/{api,web,admin,space,live}/.env
└── data/                         # generated data volumes (see below)
```

## Production images, no source volumes

The stack runs the repository's production images; code is built into the image
and only data is mounted from the host.

| Service                                    | Dockerfile                    | Runtime                                                   |
| ------------------------------------------ | ----------------------------- | --------------------------------------------------------- |
| `migrator`, `api`, `worker`, `beat-worker` | `apps/api/Dockerfile.api`     | gunicorn + uvicorn worker, celery worker/beat, migrations |
| `web`                                      | `apps/web/Dockerfile.web`     | static React Router build served by Caddy on :3000        |
| `admin`                                    | `apps/admin/Dockerfile.admin` | static build served under `/god-mode` on :3000            |
| `space`                                    | `apps/space/Dockerfile.space` | `react-router-serve` under `/spaces` on :3000             |
| `live`                                     | `apps/live/Dockerfile.live`   | node server under `/live` on :3000                        |
| `proxy`                                    | `proxy/Dockerfile`            | Caddy on :80/:443 (Caddyfile baked in)                    |

Front-end URLs (`VITE_*`) are **baked at build time** from `PLANE_PUBLIC_URL`, so
changing the public address requires rebuilding `web`, `admin`, `space` and
`live` — `deploy.sh` does that by default.

### Data volumes

All persistent state is host directories under `${PLANE_DATA_DIR:-./data}`,
mounted only on the data services. The root is chosen with `--data-dir` (aliases
`--root-path` / `--volumes-path`) on `deploy.sh`, which writes `PLANE_DATA_DIR`
to the root `.env` so Compose and the scripts point at the same place:
`--data-dir /srv/plane/data` produces `/srv/plane/data/pgdata`, `/srv/plane/data/redis`,
`/srv/plane/data/mq`, `/srv/plane/data/minio` and `/srv/plane/data/caddy`. A
relative value is resolved against the repository root.

| Host path     | Container                  | Service                             |
| ------------- | -------------------------- | ----------------------------------- |
| `data/pgdata` | `/var/lib/postgresql/data` | `plane-db`                          |
| `data/redis`  | `/data`                    | `plane-redis`                       |
| `data/mq`     | `/var/lib/rabbitmq`        | `plane-mq`                          |
| `data/minio`  | `/export`                  | `plane-minio` (uploads)             |
| `data/caddy`  | `/data`                    | `proxy` (certificate + internal CA) |

Everything else comes from env files (`env_file:`) or build args; there is no
`./apps/api:/code`, `./apps/live/.env:...` or similar bind mount.

## Exemplo de uso

```bash
# neste checkout, com IPv6 público e porta 8443
/root/workspace-hd/projetos/plane/deploy/all-in-one/scripts/deploy.sh \
  --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443"
```

Sem argumentos o mesmo script reusa a URL salva em `PLANE_PUBLIC_URL` (ou detecta
o IPv6 do host) e executa todas as etapas — veja a seção 4. Para HTTPS numa porta
própria (por exemplo 8043) use `--ssl-port`; para apontar os volumes de dados
para outro diretório raiz, informe `--data-dir`:

```bash
/root/workspace-hd/projetos/plane/deploy/all-in-one/scripts/deploy.sh \
  --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443" \
  --data-dir /srv/plane/data

# HTTPS na 8043 (o --ssl-port também vira a porta da URL quando ela não tem porta)
/root/workspace-hd/projetos/plane/deploy/all-in-one/scripts/deploy.sh \
  --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]" \
  --ssl-port 8043

# com limites de requisição mais altos (evita 429 em uso normal/atrás de NAT)
/root/workspace-hd/projetos/plane/deploy/all-in-one/scripts/deploy.sh \
  --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]" \
  --ssl-port 8043 \
  --anon-rate-limit 1000/minute \
  --static-rate-limit 10000 \
  --data-dir /srv/plane/data
```

## 1. Docker IPv6 support

Published ports on an IPv6 front end need `ip6tables` enabled in Docker.

`deploy.sh` fills every variable the stack needs before Compose runs: root `.env`
(`PLANE_PUBLIC_URL`, `PLANE_DATA_DIR`, proxy port, credentials), `apps/api/.env`
(URLs, CORS/CSRF origin, MinIO scheme), `apps/{web,admin,space,live}/.env`
(`VITE_*` plus live URLs) and the front build args (`VITE_*` from
`PLANE_PUBLIC_URL`).

`deploy.sh` does it automatically when the resolved URL is an IPv6 literal: it
backs up `/etc/docker/daemon.json`, merges `{ "ip6tables": true }` and restarts
Docker only when no containers are running (otherwise pass `--restart-docker`,
since a restart stops every container on the host). `--no-ip6tables` skips it.

Manual equivalent:

```bash
sudo deploy/all-in-one/scripts/docker-ip6tables.sh --dry-run   # inspect the merge
sudo deploy/all-in-one/scripts/docker-ip6tables.sh --restart   # write + restart docker
```

## 2. Environment files

```bash
deploy/all-in-one/scripts/gen-envs.sh \
  --host plane.home.arpa \
  --ipv6 2804:14c:49e:102c:9e6b:ff:fe0f:70f5
```

Creates (and never overwrites without `--force`):

| File                                                  | Purpose                                                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| `.env`                                                | Compose substitution: Postgres, RabbitMQ, MinIO credentials, data dir, ports |
| `apps/api/.env`                                       | Django settings, broker/cache/storage URLs, public base URLs                 |
| `apps/web/.env`, `apps/admin/.env`, `apps/space/.env` | `VITE_*` base URLs (identical files)                                         |
| `apps/live/.env`                                      | Live server port, API/Redis addresses, `LIVE_SERVER_SECRET_KEY`              |

The production front builds take their `VITE_*` URLs from `PLANE_PUBLIC_URL` in
the root `.env` (passed as build args), which `set-frontend-urls.sh` writes.

A single random secret is generated and reused; pass `--secret` to supply your
own. `CORS_ALLOWED_ORIGINS` doubles as `CSRF_TRUSTED_ORIGINS`; `--public-url`
rewrites it with the real scheme and host (a bare `*` is not a wildcard), and
serving `http://` behind an HTTPS page rejects every POST with 403.

### One URL for everything (including an IPv6 literal)

`deploy.sh --public-url` derives the host, port and certificate SAN from a single
origin and writes every env file consistently:

```bash
deploy/all-in-one/scripts/deploy.sh \
  --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443"
```

It performs, in order:

1. `gen-envs.sh` with the host/IPv6 and `--data-dir` derived from the flags (if env files are missing; an existing `.env` still gets `PLANE_PUBLIC_URL`, ports and `PLANE_DATA_DIR` updated);
2. `set-frontend-urls.sh --base-url …`, which updates
   `apps/{web,admin,space,live}/.env`, `apps/api/.env` (`WEB_URL` and the other
   `*_BASE_URL`, `CORS_ALLOWED_ORIGINS`/CSRF origin, `MINIO_ENDPOINT_SSL`) and the
   proxy port (`PLANE_HTTPS_PORT`/`PLANE_HTTP_PORT`) in the root `.env`;
3. the self-signed certificate with the IPv6 in the SAN (or the DNS name);
4. `docker compose up -d --build` (front builds receive `PLANE_PUBLIC_URL` as
   build args), wait for the migrator and a forced recreate of `api`, `worker`,
   `beat-worker`, the four front ends and `proxy`.

Use `--force-certs` when the address changed and the certificate already existed.

### Moving to another address later

```bash
deploy/all-in-one/scripts/set-frontend-urls.sh \
  --base-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443"
docker compose -f docker-compose-allinone.yml build web admin space live
docker compose -f docker-compose-allinone.yml up -d --no-deps --force-recreate \
  api worker beat-worker web admin space live proxy
```

`--fronts-only` keeps `apps/api/.env` and the proxy port untouched. Changing the
host invalidates existing sessions (cookies are host-only).

## 3. Certificate

`gen-certs.sh` creates a self-signed EC certificate with `localhost`, the
configured host and the optional IPv6 in the SAN:

```
data/caddy/custom-certs/plane.crt
data/caddy/custom-certs/plane.key
```

`deploy.sh` calls it automatically when the certificate is missing. Regenerate
with `--force`. On the machine browsing Plane, trust it:

```bash
sudo proxy/trust-ca.sh
```

## 4. Deploy (one command)

```bash
deploy/all-in-one/scripts/deploy.sh
# ou, pelo caminho absoluto deste checkout:
/root/workspace-hd/projetos/plane/deploy/all-in-one/scripts/deploy.sh
```

No arguments are required. It resolves the public URL (the saved
`PLANE_PUBLIC_URL`, otherwise the host's first global IPv6, otherwise
`https://plane.home.arpa`; `--port` adds a port) and then performs every step:

1. renders the env files (unless `--skip-envs`);
2. writes the API and front-end URLs, `CORS_ALLOWED_ORIGINS`/CSRF origin and the
   proxy port (`set-frontend-urls.sh`);
3. enables Docker `ip6tables` when the URL is IPv6 (see section 1);
4. creates `data/{redis,mq,minio,pgdata,caddy}` and gives `data/mq` to `999:999`
   (RabbitMQ crash-loops otherwise);
5. generates the certificate with the host/IPv6 in the SAN, unless it already
   exists (`--force-certs` regenerates);
6. `docker compose up -d --build`;
7. builds the production images and waits for the `migrator` to finish;
8. force-recreates `api`, `worker`, `beat-worker`, the four front ends and
   `proxy` so they pick up the new env files;
9. smoke-tests `/`, `/api/`, `/god-mode/` and `/spaces/` over HTTPS.

Useful flags:

| Flag                         | Effect                                                        |
| ---------------------------- | ------------------------------------------------------------- |
| `--public-url URL`           | Explicit origin, including an IPv6 literal with a port        |
| `--port <p>`                 | Port for an automatically detected IPv6 URL                   |
| `--force-certs`              | Regenerate the certificate (address changed)                  |
| `--trust-ca`                 | Install the certificate in this host's trust store            |
| `--no-ip6tables`             | Leave `/etc/docker/daemon.json` untouched                     |
| `--restart-docker`           | Allow a Docker restart even with other containers running     |
| `--no-verify`                | Skip the HTTP smoke test                                      |
| `--no-build` / `--skip-envs` | Skip image builds / env rendering (rebuild after URL changes) |
| `--dry-run`                  | Print the resolved plan and exit without changing anything    |

Manual fallback:

```bash
install -d data/redis data/mq data/minio data/pgdata data/caddy
sudo chown -R 999:999 data/mq
docker compose -f docker-compose-allinone.yml up -d --build
docker compose -f docker-compose-allinone.yml logs -f migrator
```

## 5. Update

```bash
deploy/all-in-one/scripts/update.sh              # pull + rebuild the front ends
deploy/all-in-one/scripts/update.sh --all        # pull + rebuild every image
PLANE_GIT_REMOTE=origink deploy/all-in-one/scripts/update.sh
```

`--no-pull` skips git. API changes need `--all` (or a manual rebuild of
`api`/`worker`/`beat-worker`).

## Useful commands

```bash
docker compose -f docker-compose-allinone.yml ps
docker compose -f docker-compose-allinone.yml logs -f api
docker compose -f docker-compose-allinone.yml restart web admin space live
docker compose -f docker-compose-allinone.yml down          # data stays in ./data
```

## Rate limits (429 Too Many Requests)

Two layers can return 429:

| Layer                                       | What it limits                                                                                                                                                                                                 | Where to tune                                                       | Default                |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------- | ----- | --------------- | --------------------------------------------------------------------------- |
| API (Django/DRF)                            | anonymous API calls (`ANON_RATE_LIMIT`), asset downloads (`ASSET_RATE_LIMIT`), auth/sign-in POSTs (`AUTHENTICATION_RATE_LIMIT`), API tokens (`API_KEY_RATE_LIMIT`) — in `apps/api/.env`, format `<num>/<second | minute                                                              | hour                   | day>` | `apps/api/.env` | `300/minute` anon, `30/minute` asset, `60/minute` auth, `60/minute` API key |
| Static front servers (`web`, `admin` Caddy) | static asset and page requests per client IP                                                                                                                                                                   | root `.env`: `STATIC_RATE_LIMIT_EVENTS`, `STATIC_RATE_LIMIT_WINDOW` | `3000` events per `1m` |

`deploy.sh` can set all of them and recreate the affected services in one go:

```bash
deploy/all-in-one/scripts/deploy.sh \
  --anon-rate-limit 1000/minute \
  --auth-rate-limit 120/minute \
  --asset-rate-limit 120/minute \
  --api-key-rate-limit 300/minute \
  --static-rate-limit 10000 \
  --static-rate-window 1m
```

It validates each value, writes the API keys to `apps/api/.env` and the static
keys to the root `.env`, and the normal deploy recreate picks them up
(`--dry-run` prints the resulting values without writing). To change the env
files by hand instead:

```bash
# API limits (settings are read at process start)
docker compose -f docker-compose-allinone.yml up -d --no-deps --force-recreate api worker beat-worker
# static limits (Caddy reads the env at container start)
docker compose -f docker-compose-allinone.yml up -d --no-deps --force-recreate web admin
```

The first deploy after pulling the change that made these limits configurable
requires a rebuild (`deploy/all-in-one/scripts/deploy.sh`) because the API
settings and the front Caddyfiles live in the images.

Note: behind Docker's published ports or a NAT, several clients can share one
client IP (the API logs show `172.x` as `remote_addr`), so they also share one
throttle bucket; raise `ANON_RATE_LIMIT` and `STATIC_RATE_LIMIT_EVENTS` when the
whole site sits behind one address.

## Criação de conta: senha forte (erro PASSWORD_TOO_WEAK)

O formulário de cadastro (web, space e o setup inicial do god-mode) só libera o
envio quando a senha tem **8+ caracteres, 1 maiúscula, 1 minúscula, 1 número e 1
caractere especial** (`!@#$%^&*()-_+=[]{}|;:'",.<>?/`). A API, porém, também
avalia a senha com o estimador **zxcvbn** e exige **score >= 3**: senhas
previsíveis são rejeitadas com o código `PASSWORD_TOO_WEAK` (5021), exibido como
_"Password too weak — Please use a stronger password."_ mesmo que o medidor do
front tenha mostrado "Password is strong".

São rejeitadas senhas que combinam palavra comum/nome/marca/ano/teclado com
número ou símbolo, por exemplo: `Admin@123`, `Plane@123`, `Brasil@123`,
`Password1!`, `Qwerty@123`, `Abc@12345`, `Aa1!aaaa`.

Para os usuários criarem a conta sem erro, oriente a usar uma frase com palavras
não relacionadas ou uma sequência aleatória, mantendo as 4 classes de caracteres.
Exemplos que passam na validação (não reutilize exatamente estes):

- `Chuva-Verde-42#Lua`
- `Vermelho-Orbita-84#Trem`
- `K9#vQ2$mL7@pR4x`

O log da API confirma o motivo com a linha `Password is not strong enough` no
logger `plane.authentication` (não é erro de deploy/ambiente).

## Troubleshooting

- **RabbitMQ restart loop** — `data/mq` must be owned by `999:999`.
- **Proxy exits at boot** — the certificate is missing. Run
  `gen-certs.sh`, then `docker compose ... restart proxy`.
- **Plane unreachable over IPv6** — confirm `ip6tables` in
  `/etc/docker/daemon.json`, restart Docker, and check the proxy binding with
  `docker compose -f docker-compose-allinone.yml port proxy 443`.
- **Every POST returns 403 / “CSRF Verification Failed”** — the page URL does not
  match `--public-url` (scheme, host or port). Example: deployed with
  `--public-url http://[v6] --port 8080` but opened `https://[v6]` or
  `https://[v6]:8043` — the admin app posts to the http URL and Django rejects the
  Origin. Deploy with the exact origin you browse, e.g.
  `--public-url "https://[v6]" --ssl-port 8043` and open
  `https://[v6]:8043/god-mode/`.
- **CSRF only after switching http ↔ https on the same host** — cookies are
  shared across ports; a `Secure` `csrftoken` left by an earlier https visit
  cannot be overwritten over http, so the POST arrives without a cookie. Clear
  the site cookies (DevTools → Application → Clear site data) or serve the site
  on the scheme you use. The deploy smoke test now checks the CSRF flow and
  prints the reason hint when it fails.
- **Front ends show stale URLs** — the URLs are baked at build time; run
  `deploy.sh` (or `docker compose build web admin space live` after
  `set-frontend-urls.sh`) instead of only restarting the containers.
