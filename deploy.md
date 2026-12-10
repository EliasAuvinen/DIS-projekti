# Deploying Nordflix

> **Status: draft.** The database/Keycloak stack (M0), the backend API, the seed and the frontend dev server
> (M1–M2) exist; the frontend container and the Caddy proxy do not yet. Nothing has been run in Docker yet. Sections marked
> **TODO** must be completed when that code lands.

The whole prototype runs as one Docker Compose stack. Locally it is used for development; for grading
and the video it runs on **one cloud VM** behind **Caddy** (automatic HTTPS).

---

## 1. Requirements

| | Local development | Cloud VM |
|---|---|---|
| CPU | 4 cores | 4 vCPU |
| RAM | 12 GB+ free for Docker (stack uses ~6–8 GB) | **16 GB recommended** (8 GB is the bare minimum) |
| Disk | 20 GB free | 40 GB+ |
| Software | Docker Desktop (WSL 2 backend on Windows), Git, Node.js 22 | Ubuntu 24.04, Docker Engine + Compose plugin, Git |

### Picking a VM (free or student options)

| Option | Cost | Notes |
|---|---|---|
| **Oracle Cloud Always Free**, Ampere A1 (ARM) | Free | Up to 4 OCPU / 24 GB RAM. All images we use have ARM64 builds. Free capacity is often "out of stock" in busy regions; try another availability domain or retry later. Needs a card for identity check. |
| **Azure for Students** | $100 credit, no card | e.g. `B4ms` (4 vCPU / 16 GB). Stop (deallocate) the VM when not in use to save credit. |
| Google Cloud free trial | $300 credit for 90 days | e.g. `e2-standard-4` (16 GB). |
| AWS free tier | Free | Too small (1 GB RAM). **Not suitable.** |

Decide as a team: **TODO: chosen provider, region, VM size, who owns the account.**

### Domain for HTTPS

`keycloak-js` only works over HTTPS (except on `localhost`), so the VM needs a hostname. Free options:

- **sslip.io**: `nordflix.<ip-with-dashes>.sslip.io`, no sign-up. Sub-domains like `auth.…` and `media.…` work automatically.
- **DuckDNS**: `yourname.duckdns.org` (free account), sub-domains also resolve.

The stack uses three hostnames (replace `<domain>`):

| Hostname | Goes to |
|---|---|
| `<domain>` | frontend (`/`) and backend (`/api`) |
| `auth.<domain>` | Keycloak |
| `media.<domain>` | MinIO (`minio-a`, fallback `minio-b`) for presigned video URLs |

---

## 2. Local development

On Windows, install **Docker Desktop** (WSL 2 backend; free for personal and education use) and start it once.
The default WSL 2 memory limit (half of the RAM) is enough on a 16 GB+ machine.

```powershell
git clone <repo-url> nordflix
cd nordflix
Copy-Item .env.example .env
docker compose up -d
```

The first start pulls about 3 GB of images and takes 2–3 minutes (Cassandra nodes start one after the other).
Check that it worked:

```powershell
docker compose ps -a
```

All long-running services should be `healthy`; `mongo-init`, `cassandra-init` and `minio-init` should be
`Exited (0)`. Then run the full check (Git Bash):

```bash
bash scripts/check-cluster.sh
```

It must end with `All checks passed.` If an init container failed, read its log, e.g.
`docker compose logs minio-init`.

Load the mock data (once; takes about a minute, most of it generating the sample videos):

```powershell
docker compose run --rm seed
```

To replace the data later, add `--reset` (and `--skip-media` to keep the existing videos/artwork):

```powershell
docker compose run --rm seed --reset
```

Start the API:

```powershell
docker compose up -d backend
```

Start the frontend (dev server with hot reload; proxies `/api` to the backend on :4000):

```powershell
cd frontend
npm install
npm run dev
```

Sign in as a demo user, e.g. `anna.virtanen@example.com` / `Nordflix123!` (fake demo password, see `.env.example`).

To work on the UI **without Docker**, `npm run dev:mock` serves the same app against an in-memory mock API
(Anna's data, no Keycloak, nothing stored). Development only; never use it for the video.

Then open:

| URL | What | Exists |
|---|---|---|
| http://localhost:5173 | Frontend (`npm run dev` in `frontend/`) | yes |
| http://localhost:4000/api/health | Backend liveness | yes |
| http://localhost:4000/api/me | Signed-in user (needs a Keycloak token) | yes |
| http://localhost:4000/api/cluster | Backend cluster status | TODO |
| http://localhost:8080 | Keycloak (admin user in `.env`; realm `nordflix`) | yes |
| http://localhost:9001 / :9011 | MinIO console of minio-a / minio-b | yes |

To start again from empty databases (re-runs every init script and the realm import):

```powershell
docker compose down -v
docker compose up -d
```

Locally everything is plain HTTP; `localhost` counts as secure for `keycloak-js`.

---

## 3. Cloud VM deployment

### 3.1 Create the VM

1. Create an Ubuntu 24.04 VM with the size from section 1 and your SSH key.
2. Allow inbound **TCP 22, 80, 443** only in the provider's firewall / security group.
   *Oracle only:* Ubuntu images also block ports in `iptables`; open 80/443 there too:
   ```bash
   sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save
   ```
3. Note the public IP and set up the domain (section 1).

### 3.2 Install Docker

```bash
ssh ubuntu@<public-ip>
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
docker compose version
```

### 3.3 Get the code and configure

```bash
git clone <repo-url> nordflix && cd nordflix
cp .env.example .env
nano .env
```

Values to change for the cloud (**TODO: confirm names when `.env.example` exists**):

| Variable | Example | Purpose |
|---|---|---|
| `PUBLIC_DOMAIN` | `nordflix.1-2-3-4.sslip.io` | Used by Caddy, frontend build, Keycloak hostname |
| `KC_HOSTNAME` | `https://auth.nordflix.1-2-3-4.sslip.io` | Keycloak public URL |
| `KEYCLOAK_ADMIN_PASSWORD` | long random string | Keycloak admin |
| `POSTGRES_PASSWORD`, `REPLICATION_PASSWORD` | long random strings | PostgreSQL shards |
| `MINIO_ROOT_PASSWORD` | long random string | MinIO |
| `MINIO_PUBLIC_URL` | `https://media.nordflix.1-2-3-4.sslip.io` | Host that presigned URLs are signed for |
| `DEMO_FEATURES` | `true` | Turns on the demo-only country switcher, Cluster status page and `X-Served-By` header (keep `true` for the video) |

Generate random strings with `openssl rand -base64 24`.

### 3.4 Start

```bash
docker compose --profile cloud up -d --build     # 'cloud' profile adds Caddy (TODO: confirm)
docker compose ps                                # all services healthy?
docker compose run --rm seed                     # TODO: once the seed exists
```

Caddy gets Let's Encrypt certificates automatically on first start (ports 80/443 must be reachable).
Open `https://<domain>` and log in with a demo user.

### 3.5 Security on the VM

- Databases, Keycloak admin and MinIO console are **not** published to the internet: in the cloud
  profile they bind to `127.0.0.1` only. Reach them for the video with an SSH tunnel, e.g.
  `ssh -L 9001:localhost:9001 ubuntu@<public-ip>` for the MinIO console.
- Only demo data and fake passwords are stored. Do not reuse real passwords.

---

## 4. Operating it

| Task | Command |
|---|---|
| See status | `docker compose ps` |
| Logs of one service | `docker compose logs -f backend` |
| Restart after code change | `git pull && docker compose up -d --build backend frontend` |
| Reset all data (destroys volumes) | `docker compose down -v && docker compose up -d && docker compose run --rm seed` |
| Stop to save credit | `docker compose stop` (and stop/deallocate the VM in the cloud console) |

Fault-tolerance demo commands (also in [project.md](project.md) section 7):

```bash
docker stop mongo-1        # Mongo elects a new primary
docker stop cassandra-2    # progress still saved (RF 2, consistency ONE)
docker stop minio-a        # backend presigns against minio-b
docker start mongo-1 cassandra-2 minio-a
```

---

## 5. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Login page loops or "Web Crypto API is not available" | App not served over HTTPS, or `KC_HOSTNAME` wrong |
| Video request returns 403 `SignatureDoesNotMatch` | URL signed for the internal host; check `MINIO_PUBLIC_URL` |
| Cassandra container exits with code 137 | Out of memory; check heap settings, VM size |
| Profile or plan change hangs | PostgreSQL standby of that shard is down (synchronous commit waits). Start the standby |
| Mongo "not primary" errors right after start | Replica set still electing; wait ~10 s or check the init container logs |
| Caddy cannot get a certificate | Ports 80/443 closed (cloud firewall or Oracle `iptables`), or DNS not pointing at the VM yet |
