# UPAHAR Food-Ordering Platform (4 Frontends + 1 Common Backend)

> Rollback checkpoint saved on GitHub tag `pinode-999` and branch `backup-pinode-999`.

## Architecture

```text
UPAHAR/
├── frontend/
│   ├── customer/    (Next.js 16 - Port 3000) Customer storefront, checkout, live GPS tracking
│   ├── admin/       (Next.js 16 - Port 3001) Admin dashboard & Kitchen Display System (/kitchen)
│   ├── rider/       (Next.js 16 - Port 3002) Delivery partner app (/delivery)
│   └── developer/   (Next.js 16 - Port 3003) Developer Master Hub (/portal) & Apps (/apps)
├── backend/         (Node.js + Express + Socket.IO + Prisma - Port 5000)
│   ├── prisma/      Shared PostgreSQL schema & seed
│   └── src/
│       ├── config/      env.js, db.js
│       ├── controllers/ auth, customer, menu, category, order, delivery, restaurant, upload
│       ├── middleware/  JWT auth (Cookie + Bearer) & rate limiting
│       ├── models/      Prisma client + domain constants
│       ├── routes/      REST API routes (/api/*)
│       ├── services/    storeHours, subsiteData, deliveryZones, coupons, mailer, customerOtp
│       ├── sockets/     Socket.IO real-time server + SSE fallback
│       └── server.js    Central Express + Socket.IO entrypoint
└── package.json
```

All 4 frontends communicate with **ONE centralized backend** (`backend/`) and **ONE shared Supabase PostgreSQL database**.

---

## Local Development

### 1. Start the Centralized Backend (Port `5000`)
```bash
cd backend
npm install
npx prisma generate
npm run dev
```
Verify health & database connectivity: `GET http://localhost:5000/health`

### 2. Start Each Frontend Independently
In separate terminals (or via root scripts):
```bash
npm run dev:customer   # http://localhost:3000
npm run dev:admin      # http://localhost:3001
npm run dev:rider      # http://localhost:3002
npm run dev:developer  # http://localhost:3003
```

---

## Environment Variables

- **`backend/.env`**: `PORT=5000`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `CORS_ORIGINS`, `CUSTOMER_FRONTEND_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SMTP_*`
- **Each `frontend/<app>/.env.local`**:
  ```env
  NEXT_PUBLIC_API_URL=http://localhost:5000
  NEXT_PUBLIC_SOCKET_URL=http://localhost:5000
  BACKEND_URL=http://localhost:5000
  ```

---

## Independent Deployment

1. **Backend (`backend/`)**: Deploy to a persistent Node.js host (**Render**, **Railway**, **Fly.io**, or **VPS**) so Express + Socket.IO WebSockets stay connected. Set `CORS_ORIGINS` to your 4 production frontend URLs.
2. **4 Frontends (`frontend/customer`, `frontend/admin`, `frontend/rider`, `frontend/developer`)**: Deploy each as a separate **Vercel** project by setting the **Root Directory** to `frontend/<app>` and setting `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SOCKET_URL`, and `BACKEND_URL` to your deployed backend URL.
