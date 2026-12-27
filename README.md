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
| `backend/src/index.js` | Express 5 app and the files API, presigned URLs from AWS SDK v3 |
| `backend/src/auth.js` | Accounts, sessions, roles and the users API |
| `backend/src/valkey.js`, `errors.js` | Valkey client (`iovalkey`) and the error format |
| `frontend/src/App.jsx` | Header and picking the page by path |
| `frontend/src/Upload.jsx`, `Download.jsx` | Upload with drag and drop and progress, download page |
| `frontend/src/Files.jsx`, `Users.jsx` | File list (with editing for admins) and user roles |
| `frontend/src/Login.jsx` | Login and registration |
| `*/Containerfile` | Images: backend on `node:24-alpine`, frontend built with Vite and served by `nginx:1.30-alpine` |
| `.github/workflows/build.yml` | CI: pushes images to DockerHub and bumps the tags in fileshare-gitops |

## Accounts and roles

| | Anyone with the link | User | Admin |
|---|---|---|---|
| Download a file | yes | yes | yes |
| Upload files | no | yes | yes |
| File list | no | own files | all files |
| Edit and delete shares | no | no | yes |
| User list and roles | no | no | yes |

Anyone can register and gets the `user` role. The `admin` account is created on startup with the password
from `ADMIN_PASSWORD`, and an admin can give the role to others. An admin can change a file's name and
expiry date (at most 7 days from the upload) or delete the share.

## How it works

Upload:

1. A logged-in user picks a file, and the frontend sends `POST /api/files` with its name, type and size.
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
| `POST /api/register`, `POST /api/login` | `201`/`200 { user }` and a session cookie, `400`, `401`, `409` login taken, `429` |
| `POST /api/logout` | `204` |
| `GET /api/me` | `200 { user }`, `user` is `null` when not logged in |
| `GET /api/files` | `200 { files }`: own files, or all of them for an admin |
| `POST /api/files` | `201 { code, uploadUrl }`, `400` invalid data, `413` file too large |
| `POST /api/files/{code}/complete` | `200 { code, expiresAt }`, `400` file not in S3, `404` |
| `GET /api/files/{code}` | `200 { filename, contentType, size, expiresAt, downloadUrl }`, `404` |
| `PATCH /api/files/{code}` | admin: `200 { code, filename, expiresAt }`, `400`, `404` |
| `DELETE /api/files/{code}` | admin: `204`, `404` |
| `GET /api/users` | admin: `200 { users }` |
| `PATCH /api/users/{login}` | admin: `200` with the new role, `400`, `404` |
| `GET /healthz` | `200` when the process is running (liveness) |
| `GET /ready` | `200` when connected to Valkey, otherwise `503` (readiness) |

Without a login the API returns `401`, without the admin role `403`. `GET /api/files/{code}` is public.

Errors look like `{ "error": { "code": "...", "message": "..." } }`, and `message` is ready to be
shown to the user.

The backend is configured with environment variables: `S3_BUCKET`, `AWS_REGION`, `VALKEY_URL`,
`VALKEY_PASSWORD`, `ADMIN_PASSWORD`, `MAX_FILE_SIZE` (bytes, 100 MB by default), `PORT` (3000 by default).

## Design decisions

- **AWS credentials from IRSA.** There are no keys in the code. The SDK picks up temporary credentials
  for the `fileshare-backend` role, which EKS injects into the pod. The role only has `GetObject` and `PutObject`.
- **Size checked on `complete`.** A presigned `PUT` can't enforce the file size, so the backend compares
  it with what actually landed in S3.
- **No checksums in presigned URLs** (`requestChecksumCalculation: 'WHEN_REQUIRED'`).
  By default the SDK adds an empty body checksum to the URL, and uploads from the browser fail.
- **Valkey without an offline queue.** When Valkey is down, requests fail right away and `/ready`
  returns 503, so Kubernetes stops sending traffic to the pod.
- **Sessions in Valkey.** The cookie (`HttpOnly`, `SameSite=Strict`) only holds a random token, and the session
  expires after 24 hours. Any backend pod can handle any request, and a role change works right away.
- **Passwords hashed with scrypt** from `node:crypto`, with a separate salt for each account. After 10 failed logins
  from one IP address, that account is blocked for that address for 15 minutes.
- **Deleting a share removes only the metadata.** The link stops working right away, and S3 deletes the file itself
  with the lifecycle rule, so the backend doesn't need `DeleteObject`. A download URL issued earlier works until
  it expires (up to an hour).
- **No routing library.** There are only a few pages, and nginx (`try_files`) returns `index.html` for every
  path, so checking the path is enough.
- **Copying the link by selecting text.** `navigator.clipboard` requires HTTPS, and the app runs
  over HTTP, so the button uses a temporary text field and `document.execCommand('copy')`.

## Running locally

The backend needs Valkey, and for uploads also an S3 bucket and AWS credentials
(e.g. `AWS_PROFILE`):

```sh
podman run -d --name valkey -p 6379:6379 valkey/valkey:9.1-alpine
cd backend && npm install && ADMIN_PASSWORD=<password> S3_BUCKET=fileshare-files-<account ID> npm run dev   # http://localhost:3000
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
