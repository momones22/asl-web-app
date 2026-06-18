# ASL Communication Assistant

Production-ready web application built around the existing ASL SVM recognition pipeline.

## Applications

- `frontend/`: Next.js 15, React 19, TypeScript, Tailwind CSS, local MediaPipe Hands assets.
- `backend/`: FastAPI, scikit-learn SVM inference, suggestions, history, and SQLite.
- `backend/models/`: Repository-local trained model and label encoder.

## Local Development

Backend:

```powershell
cd C:\project\asl-web-app\backend
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Frontend:

```powershell
cd C:\project\asl-web-app\frontend
$env:NEXT_PUBLIC_API_BASE='http://127.0.0.1:8000'
npm install
npm run dev
```

Open `http://127.0.0.1:3000` and allow camera access.

## Validation

```powershell
cd frontend
npm run lint
npm run typecheck
npm run build
```

The backend health endpoints are `/health` and `/health/ready`.

See [DEPLOYMENT.md](DEPLOYMENT.md) for Vercel and Railway instructions and [DEPLOYMENT_READINESS_REPORT.md](DEPLOYMENT_READINESS_REPORT.md) for the full audit.
