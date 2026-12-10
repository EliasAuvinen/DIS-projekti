# Nordflix

Nordflix is our prototype for the Data-Intensive Systems course (CT80A0000, LUT 2026), team "joo o". It is a Nordic video streaming service that uses several separate databases with partitioning and replication. Everything runs in Docker containers, so it can be started on any computer that has Docker.

Databases and services:

- PostgreSQL: accounts, profiles and billing. Two shards (FI and SE), each with a primary and a synchronous standby.
- MongoDB: the catalogue, a 3-node replica set.
- Cassandra: watch history and progress, 2 nodes with replication factor 2.
- MinIO: videos and artwork, two instances with bucket replication.
- Keycloak: login and roles.
- Backend: Node.js, Express and TypeScript.
- Frontend: React, TypeScript and Vite.

More details are in project.md, deploy.md and REFERENCES.md.

## Requirements

- Docker Desktop (Windows, Mac or Linux)
- 16 GB of RAM in the computer, Docker needs about 8 GB of it
- About 20 GB of free disk space
- Node.js 22 or newer
- Git, or download the repository as a ZIP from GitHub

These ports need to be free: 4000, 5173, 5432, 5433, 5442, 5443, 8080, 9000, 9001, 9010, 9011, 9042, 9043, 27017, 27018 and 27019.

## Setup

Clone the repository and create the .env file:

```
git clone https://github.com/EliasAuvinen/DIS-projekti.git
cd DIS-projekti
cp .env.example .env
```

On Windows PowerShell use `Copy-Item .env.example .env` instead of cp. The .env file only has fake development passwords.

Start the databases, Keycloak and the backend:

```
docker compose up -d
```

The first start downloads about 3 GB and takes a few minutes. Check that everything is running:

```
docker compose ps -a
```

All containers should be healthy. mongo-init, cassandra-init and minio-init should show Exited (0), they only set up replication and then stop.

You can also run a full check of the replication and partitioning. It needs bash, so on Windows run it in Git Bash:

```
bash scripts/check-cluster.sh
```

It should end with "All checks passed."

Load the mock data (only once, takes about a minute):

```
docker compose run --rm seed
```

Start the frontend:

```
cd frontend
npm install
npm run dev
```

Then open http://localhost:5173 in the browser.

## Demo users

All demo users have the password `Nordflix123!`. It is a fake password only for this prototype.

- anna.virtanen@example.com (Finland, main demo user)
- erik.andersson@example.com (Sweden)
- liisa.korhonen@example.com, aino.makinen@example.com, juha.nieminen@example.com (Finland)
- oskar.lindqvist@example.com, sofia.berg@example.com, maja.nilsson@example.com (Sweden)
- kimmo.content@nordflix.example (content manager, staff)
- sanna.support@nordflix.example (support agent, staff)

Other addresses:

- API health check: http://localhost:4000/api/health
- Keycloak: http://localhost:8080 (admin login is in .env)
- MinIO consoles: http://localhost:9001 and http://localhost:9011

## Useful commands

```
docker compose stop                    # stop, data is kept
docker compose up -d                   # start again
docker compose logs -f backend         # logs of one container
docker compose run --rm seed --reset   # replace the mock data
docker compose down -v                 # delete everything, including the data
```

If you only work on the frontend, `npm run dev:mock` in the frontend folder runs the app with fake data and without Docker. It does not use the real databases, so it is only for UI work.

## Problems

If Docker says "ports are not available", some other program is using the same port. Usually it is a locally installed PostgreSQL (5432), MongoDB (27017) or web server (8080). Stop it while running Nordflix. On Windows you can find the program with `Get-NetTCPConnection -LocalPort 8080 -State Listen` and stop it from Services.

If a container stops with exit code 137, Docker ran out of memory. Give Docker more RAM, at least 8 GB.

If mongo-init, cassandra-init or minio-init shows Exited (1), check the log with `docker compose logs mongo-init` and run `docker compose up -d` again.

If the seed says "Stores already contain data", the data is already loaded. Use `--reset` if you want to load it again.

If the login page keeps looping, open the app as http://localhost:5173 and not with an IP address.

## Video

Demo video: link will be added before the submission.
