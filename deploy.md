# Deploying Nordflix

The whole prototype runs as one Docker Compose stack. We run it locally for development, testing and recording the video. The course allows local servers, so a cloud server is not required. The cloud setup at the end of this file is optional and has not been tested yet.

The local setup was tested on 10.12.2026 on Windows 11 with Docker Desktop: all containers were healthy, check-cluster.sh passed, the seed worked, and login, profile editing and video playback worked with the real backend.

For a short quick start, see README.md.

## Requirements

Local computer:

- 4 CPU cores
- 16 GB of RAM, Docker needs at least 8 GB (the stack uses about 4.5 GB when idle and more while seeding)
- 20 GB of free disk space
- Docker Desktop (WSL 2 backend on Windows), Git and Node.js 22 or newer

Cloud VM (optional):

- 4 vCPU, 16 GB RAM (8 GB is the minimum), 40 GB disk
- Ubuntu 24.04 with Docker Engine, the Compose plugin and Git

## Local setup

Install Docker Desktop and start it once. On Windows, Docker gets half of the RAM by default, which is enough on a 16 GB computer.

If you want to limit Docker's memory, create the file `%USERPROFILE%\.wslconfig` with these lines, then run `wsl --shutdown` and start Docker Desktop again:

```
[wsl2]
memory=10GB
```

If drive C: is running out of space, Docker's data can be moved to another drive in Docker Desktop under Settings > Resources > Advanced > Disk image location.

The stack uses ports on 127.0.0.1 (the list is in README.md). If PostgreSQL, MongoDB or some web server is already installed on the computer, it can block ports 5432, 27017 or 8080. Use `PG_FI_PORT=55432` and `MONGO_PORT=37017` in `.env` if ports 5432 and 27017 are busy. The backend in Docker still uses the original internal ports.

Clone the repository and start the stack:

```
git clone <repo-url> nordflix
cd nordflix
cp .env.example .env
docker compose up -d
```

On Windows PowerShell use `Copy-Item .env.example .env`. The command starts every database, Keycloak and the backend. The first start downloads about 3 GB of images, builds the backend and takes a few minutes, because the Cassandra nodes start one after the other.

Check that everything started:

```
docker compose ps -a
```

All services should be healthy, and mongo-init, cassandra-init and minio-init should show Exited (0). Then run the full check (in Git Bash on Windows):

```
bash scripts/check-cluster.sh
```

It should end with "All checks passed." If one of the init containers failed, read its log, for example `docker compose logs minio-init`.

Load the mock data once. Most of the time goes to generating the sample videos:

```
docker compose run --rm seed
```

To replace the data later, add `--reset`. Adding `--skip-media` keeps the existing videos and artwork.

After a backend code change, rebuild the backend with `docker compose up -d --build backend`.

Start the frontend. The dev server forwards /api to the backend on port 4000:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 and log in, for example as anna.virtanen@example.com with the fake password `Nordflix123!`.

To work on the UI without Docker, `npm run dev:mock` runs the app against a mock API with Anna's data. Mock billing uses local storage for the two-tab conflict demo. Use the real stack for the recording.

Other local addresses:

- http://localhost:4000/api/health - backend health check
- http://localhost:4000/api/me - signed-in user (needs a token)
- http://localhost:5173/cluster - open directly after signing in to see live database checks. The API at `/api/cluster` needs a token and `DEMO_FEATURES=true`.
- http://localhost:8080 - Keycloak, admin login in .env, realm nordflix
- http://localhost:9001 and http://localhost:9011 - MinIO consoles of minio-a and minio-b

To start again from empty databases (this runs every init script and the realm import again):

```
docker compose down -v
docker compose up -d
```

Locally everything uses plain HTTP. Keycloak's login works because localhost counts as a secure address.

## Cloud VM (optional)

This is only needed if we want a public link that works without installing anything. It does not work yet: the frontend container, the Caddyfile and the cloud profile in docker-compose.yml still have to be written.

Possible VMs:

- Oracle Cloud Always Free (ARM, up to 4 CPUs and 24 GB RAM). Free, but needs a card, and free capacity is often out of stock. All our images have ARM builds.
- Azure for Students ($100 credit, no card), for example B4ms with 16 GB. Stop the VM when it is not used.
- Google Cloud trial ($300 for 90 days), for example e2-standard-4.
- The AWS free tier is too small (1 GB RAM).

Still to decide: provider, region, VM size and whose account it is.

Keycloak's login only works over HTTPS (except on localhost), so the VM needs a domain. sslip.io works without signing up, for example nordflix.1-2-3-4.sslip.io, and subdomains work automatically. DuckDNS is another free option. The plan is to use these hostnames:

- `<domain>` for the frontend and /api for the backend
- `auth.<domain>` for Keycloak
- `media-a.<domain>` and `media-b.<domain>` for the two MinIO instances

Create the VM with Ubuntu 24.04 and your SSH key. Only allow ports 22, 80 and 443 in the firewall. On Oracle, the Ubuntu image also blocks ports in iptables:

```
sudo iptables -I INPUT 6 -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Install Docker on the VM:

```
ssh ubuntu@<public-ip>
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
docker compose version
```

Get the code and edit .env:

```
git clone <repo-url> nordflix && cd nordflix
cp .env.example .env
nano .env
```

Change these values in .env. Generate the passwords with `openssl rand -base64 24`.

- KC_HOSTNAME: public Keycloak address, for example https://auth.nordflix.1-2-3-4.sslip.io
- NORDFLIX_WEB_URL: public frontend address, for example https://nordflix.1-2-3-4.sslip.io
- KEYCLOAK_ADMIN_PASSWORD, POSTGRES_PASSWORD, REPLICATION_PASSWORD, MINIO_ROOT_PASSWORD: long random passwords
- MINIO_A_PUBLIC_URL and MINIO_B_PUBLIC_URL: public addresses of the two MinIO instances. The video links are signed for a specific host, so these have to match what the browser uses.
- DEMO_FEATURES: keep true (country switcher, cluster status page and the X-Served-By header)
- BIND_ADDR: keep 127.0.0.1 so the databases are not open to the internet

When the cloud profile is written, Keycloak also needs `KC_PROXY_HEADERS=xforwarded` in docker-compose.yml, and the frontend build needs `VITE_KEYCLOAK_URL` set to the public Keycloak address, because Vite puts it into the build.

Start the stack:

```
docker compose --profile cloud up -d --build
docker compose ps
docker compose run --rm seed
```

Caddy gets the HTTPS certificates from Let's Encrypt on the first start, so ports 80 and 443 have to be open. Then open https://<domain> and log in.

The databases, Keycloak admin and the MinIO consoles are not open to the internet. Use an SSH tunnel to reach them, for example `ssh -L 9001:localhost:9001 ubuntu@<public-ip>` for the MinIO console. Only demo data and fake passwords are stored on the VM.

## Running it

```
docker compose ps                     # status
docker compose logs -f backend        # logs of one service
git pull && docker compose up -d --build backend   # update after code changes
docker compose stop                   # stop (on a cloud VM also stop the VM itself)
```

To reset all data: `docker compose down -v`, then `docker compose up -d` and `docker compose run --rm seed`.

Commands for the fault tolerance demo (also in project.md section 7):

```
docker stop mongo-1        # MongoDB elects a new primary
docker stop cassandra-2    # progress is still saved (RF 2, consistency ONE)
docker stop minio-a        # backend uses minio-b instead
docker start mongo-1 cassandra-2 minio-a
```

## Troubleshooting

"ports are not available" or "access a socket in a way forbidden": another program uses the port, often a locally installed PostgreSQL (5432), MongoDB (27017) or web server (8080). On Windows, `Get-NetTCPConnection -LocalPort <port> -State Listen` shows which program it is. Change the host port in `.env` and run `docker compose up -d` again.

An init container shows Exited (1): read `docker compose logs <name>`, fix the problem and run `docker compose up -d` again. The init scripts are safe to run again.

The login page loops or says "Web Crypto API is not available": the app is not on HTTPS (cloud) or not opened as localhost (local), or KC_HOSTNAME is wrong.

A video gives 403 SignatureDoesNotMatch: the link was signed for the wrong host. Check MINIO_A_PUBLIC_URL and MINIO_B_PUBLIC_URL.

Cassandra stops with exit code 137: out of memory. Give Docker more RAM (at least 8 GB) or use a bigger VM.

A profile or plan change hangs: the PostgreSQL standby of that shard is down, and synchronous commit waits for it. Start the standby.

MongoDB gives "not primary" errors right after starting: the replica set is still electing a primary. Wait about 10 seconds or check the init container logs.

Caddy cannot get a certificate: ports 80 and 443 are closed (firewall or Oracle iptables), or the domain does not point to the VM yet.
