# Credentials

Each folder maps to one deployment environment. Real secret files are gitignored — only `.example` files are committed.

## Structure

```
credentials/
  dev/
    .env                      ← real dev secrets  (gitignored)
    google-calendar.json      ← real dev GCP key  (gitignored)
  uat/
    .env.example              ← template to copy  (committed)
    .env                      ← real uat secrets  (gitignored)
    google-calendar.json.example
    google-calendar.json      ← real uat GCP key  (gitignored)
  prod/
    .env.example              ← template to copy  (committed)
    .env                      ← real prod secrets (gitignored — store in secrets manager)
    google-calendar.json.example
    google-calendar.json      ← real prod GCP key (gitignored)
```

## Switching Environments

1. Point the app at the right credentials folder by setting in root `.env`:
   ```
   CREDENTIALS_DIR=credentials/prod
   ```
   Or set it as a shell/CI environment variable.

2. Make sure `credentials/<env>/.env` and `credentials/<env>/google-calendar.json` exist and are filled in.

## Setting Up a New Environment

```bash
cp credentials/prod/.env.example credentials/prod/.env
# Edit credentials/prod/.env with real values

cp credentials/prod/google-calendar.json.example credentials/prod/google-calendar.json
# Replace with the real GCP service account JSON downloaded from Google Cloud Console
```

## Google Calendar Service Account

1. Go to [Google Cloud Console](https://console.cloud.google.com/) → IAM & Admin → Service Accounts
2. Create a service account or use existing
3. Keys → Add Key → JSON → download
4. Place the downloaded file as `credentials/<env>/google-calendar.json`
5. Share each doctor's Google Calendar with the service account email (`client_email` in the JSON)

## Prod Secret Storage

For production, do NOT keep `credentials/prod/.env` on developer machines.  
Use a secrets manager and inject at deploy time:
- **AWS**: Secrets Manager or Parameter Store → inject as env vars
- **GCP**: Secret Manager
- **Self-hosted**: HashiCorp Vault
