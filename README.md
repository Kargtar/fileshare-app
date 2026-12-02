# fileshare-app

English | [Polski](README.pl.md)

An app for sharing files temporarily: you upload a file and get a link that works for 7 days.
Files go straight from the browser to S3 through presigned URLs, and the backend only handles
metadata in Valkey. This way large files don't put load on the cluster, and the backend stays light
and stateless.

The infrastructure is in fileshare-infra, and the deployment in fileshare-gitops.

## Contents

| File | What it does |
|---|---|
| `backend/src/index.js` | The whole API: Express 5, Valkey client (`iovalkey`), presigned URLs from AWS SDK v3 |
| `frontend/src/App.jsx` | Picks the page by path: `/d/{code}` is the download page, everything else is upload |
| `frontend/src/Upload.jsx` | Upload form and copy link button |
| `frontend/src/Download.jsx` | Download page: name, size, expiry date and the S3 link |
| `frontend/src/api.js` | `fetch` with API error handling |
| `*/Containerfile` | Images: backend on `node:24-alpine`, frontend built with Vite and served by `nginx:1.30-alpine` |
| `.github/workflows/build.yml` | CI: pushes images to DockerHub and bumps the tags in fileshare-gitops |

## How it works

Upload:

1. The frontend sends `POST /api/files` with the file's name, type and size.
2. The backend checks the size limit, generates a random 8-character code and stores a `file:{code}`
   entry in Valkey with status `pending` and a 1-hour TTL. It responds with the code and a presigned
   `PUT` URL.
3. The browser uploads the file directly to S3 under the key `files/{code}`.
4. The frontend calls `POST /api/files/{code}/complete`. The backend checks in S3 (`HeadObject`)
   that the file has arrived and has the declared size, then sets the status to `ready` with a 7-day TTL.

Download:

1. The recipient opens `/d/{code}`, and the frontend requests `GET /api/files/{code}`.
2. A missing entry or `pending` status returns 404. Otherwise the backend returns the metadata
   and a presigned download URL, valid for an hour, with the original file name in `Content-Disposition`.

When the TTL in Valkey runs out, the entry disappears and the link stops working. The file itself
is deleted from S3 by a lifecycle rule after 8 days.

## API

| Method and path | Response |
|---|---|
| `POST /api/files` | `201 { code, uploadUrl }`, `400` invalid data, `413` file too large |
| `POST /api/files/{code}/complete` | `200 { code, expiresAt }`, `400` file not in S3, `404` |
| `GET /api/files/{code}` | `200 { filename, contentType, size, expiresAt, downloadUrl }`, `404` |
| `GET /healthz` | `200` when the process is running (liveness) |
| `GET /ready` | `200` when connected to Valkey, otherwise `503` (readiness) |

Errors look like `{ "error": { "code": "...", "message": "..." } }`, and `message` is ready to be
shown to the user.

The backend is configured with environment variables: `S3_BUCKET`, `AWS_REGION`, `VALKEY_URL`,
`VALKEY_PASSWORD`, `MAX_FILE_SIZE` (bytes, 100 MB by default), `PORT` (3000 by default).

## Design decisions

- **AWS credentials from IRSA.** There are no keys in the code. The SDK picks up temporary credentials
  for the `fileshare-backend` role, which EKS injects into the pod. The role only has `GetObject` and `PutObject`.
- **Size checked on `complete`.** A presigned `PUT` can't enforce the file size, so the backend compares
  it with what actually landed in S3.
- **No checksums in presigned URLs** (`requestChecksumCalculation: 'WHEN_REQUIRED'`).
  By default the SDK adds an empty body checksum to the URL, and uploads from the browser fail.
- **Valkey without an offline queue.** When Valkey is down, requests fail right away and `/ready`
  returns 503, so Kubernetes stops sending traffic to the pod.
- **No routing library.** There are two pages, and nginx (`try_files`) returns `index.html` for every
  path, so checking the path is enough.
- **Copying the link by selecting text.** `navigator.clipboard` requires HTTPS, and the app runs
  over HTTP, so the button selects the link and uses `document.execCommand('copy')`.

## Running locally

The backend needs Valkey, and for uploads also an S3 bucket and AWS credentials
(e.g. `AWS_PROFILE`):

```sh
podman run -d --name valkey -p 6379:6379 valkey/valkey:9.1-alpine
cd backend && npm install && S3_BUCKET=fileshare-files-<account ID> npm run dev   # http://localhost:3000
cd frontend && npm install && npm run dev   # http://localhost:5173, /api proxied to the backend
```

## CI

Every push to `main` builds both images, pushes them to DockerHub tagged with the commit SHA
and bumps that tag in fileshare-gitops, and then ArgoCD deploys the new version. The same SHA goes into
the frontend (`build-arg VERSION`) and shows up in the page footer as a link to the commit. The repo
settings (Settings → Secrets and variables → Actions) need:

- variable `DOCKERHUB_USERNAME`
- secret `DOCKERHUB_TOKEN` – DockerHub access token (Read & Write)
- secret `GITOPS_TOKEN` – fine-grained GitHub token with `Contents: Read and write` on fileshare-gitops only
