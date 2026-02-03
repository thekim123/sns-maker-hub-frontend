# sns-maker-hub-frontend

React dashboard for SNS Maker Hub. It expects the API to be available at `/api`.

## Run (local)
```powershell
npm install
npm run dev
```
Open `http://localhost:5173`. Make sure the hub API is running on port 8000.

## Build
```powershell
npm run build
```

## Serve with Nginx
Copy `dist/` to your web root (example: `/var/www/sns-maker-hub`) and use the Nginx config in
`D:\workspace\sns-maker-hub\deploy\nginx\sns-maker.conf`.
