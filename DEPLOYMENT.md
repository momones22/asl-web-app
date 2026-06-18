# Production Deployment

## Architecture

- Frontend: Vercel, deployed from `frontend/`.
- Backend: Railway, deployed from `backend/`.
- Database: SQLite on a Railway persistent volume.
- Recognition: MediaPipe runs in the browser and sends 63 landmarks to the Railway API. The existing SVM and label encoder run in FastAPI.

SQLite is retained intentionally. Migrating the current raw-SQL data layer to PostgreSQL would add behavioral risk without improving the single-user graduation demonstration. Railway volume persistence makes SQLite production-safe for this workload. It remains unsuitable for multiple backend replicas or high write concurrency.

## Railway Backend

1. Create a Railway project from this repository.
2. Set the service root directory to `backend`.
3. Add a persistent volume mounted at `/data`. Railway exposes the mount as `RAILWAY_VOLUME_MOUNT_PATH`.
4. Set these variables:

   ```text
   ENVIRONMENT=production
   LOG_LEVEL=INFO
   CORS_ORIGINS=https://your-vercel-domain.vercel.app
   MODEL_SHA256=6040b64384d7796a4ad88b5bf8920a77304c8825ecf91508630395ea3298f26e
   LABEL_ENCODER_SHA256=0dc5817159eab23ebec7194af33cb531a8f93935d69e43903b9fd6491e9134c3
   ```

5. Do not set `PORT`; Railway provides it.
6. Deploy. Railway uses `railway.json`, binds to `0.0.0.0:$PORT`, and checks `/health/ready`.
7. Confirm `https://your-railway-domain/health` returns `status: ok`.

## Vercel Frontend

1. Import the same repository into Vercel.
2. Set the root directory to `frontend`.
3. Set `NEXT_PUBLIC_API_BASE` to the public Railway backend URL without a trailing slash.
4. Deploy with the Next.js preset.
5. Copy the final Vercel URL into Railway's `CORS_ORIGINS` and redeploy the backend.
6. Camera access requires HTTPS. Vercel provides HTTPS automatically.

## Local Production Check

Backend:

```powershell
cd C:\project\asl-web-app\backend
$env:CORS_ORIGINS='http://127.0.0.1:3000'
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd C:\project\asl-web-app\frontend
$env:NEXT_PUBLIC_API_BASE='http://127.0.0.1:8000'
npm install
npm run build
npm run start
```

## Remaining Operational Risks

- Pickle files must only come from this repository. Pickle loading can execute code; checksum variables should remain enabled in production.
- SQLite requires one Railway backend replica and a mounted persistent volume.
- Browser camera permissions are user-controlled. The UI provides a retry action after denial.
- The SVM was trained without probability support; displayed confidence is derived from decision margins rather than calibrated probability.
